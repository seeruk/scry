package tile

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"maps"
	"path"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/storage"
)

// ErrMapID is returned for a map ID that can't be used.
var ErrMapID = errors.New("map IDs can only have a to z, 0 to 9, - and _")

var mapID = regexp.MustCompile(`^[a-z0-9_-]+$`)

// Store keeps tiles as files, in folders for each map and region. Each file is a chunk.Message with
// all of the tile's chunks.
type Store struct {
	folder *storage.Folder
	// Held while changing a tile, so that two changes to one can't undo each other
	changing sync.Mutex
}

// NewStore returns a store that keeps its tiles in folder.
func NewStore(folder *storage.Folder) *Store {
	return &Store{folder: folder}
}

// Maps returns the IDs of the maps that have any tiles.
func (s *Store) Maps() ([]string, error) {
	entries, err := s.folder.ReadDir("maps")
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	var ids []string
	for _, entry := range entries {
		if entry.IsDir() && mapID.MatchString(entry.Name()) {
			ids = append(ids, entry.Name())
		}
	}
	return ids, nil
}

// Positions returns where each of a map's tiles is.
func (s *Store) Positions(mapID string) ([]Pos, error) {
	times, err := s.Times(mapID)
	return slices.Collect(maps.Keys(times)), err
}

// Times returns when each of a map's tiles was last written.
func (s *Store) Times(mapID string) (map[Pos]time.Time, error) {
	folder, err := MapFolder(mapID)
	if err != nil {
		return nil, err
	}
	regions, err := s.folder.ReadDir(folder)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	times := map[Pos]time.Time{}
	for _, region := range regions {
		if !region.IsDir() || !strings.HasPrefix(region.Name(), "r.") {
			continue
		}
		files, err := s.folder.ReadDir(path.Join(folder, region.Name()))
		if err != nil {
			return nil, err
		}
		for _, file := range files {
			var pos Pos
			_, err := fmt.Sscanf(file.Name(), "t.%d.%d.gz", &pos.X, &pos.Z)
			// Sscanf doesn't need the whole name to match, e.g. a tile's file that's still being written
			if err != nil || file.IsDir() || file.Name() != path.Base(tilePath("", pos)) {
				continue
			}
			info, err := file.Info()
			// It could have been deleted since it was listed
			if errors.Is(err, fs.ErrNotExist) {
				continue
			}
			if err != nil {
				return nil, err
			}
			times[pos] = info.ModTime()
		}
	}
	return times, nil
}

// Read returns a tile as it's stored, which is a chunk.Message from chunk.Marshal. It returns
// fs.ErrNotExist if none of the tile has been explored.
func (s *Store) Read(mapID string, pos Pos) ([]byte, error) {
	folder, err := MapFolder(mapID)
	if err != nil {
		return nil, err
	}
	return s.folder.Read(tilePath(folder, pos))
}

// ReplaceChunks stores a message's chunks, replacing any that the map already has. The rest of each
// tile's chunks are kept. It returns the tiles that are different afterwards, and only writes
// those. If it returns an error, some of the message's tiles may have been stored.
func (s *Store) ReplaceChunks(ctx context.Context, mapID string, message chunk.Message) ([]Pos, error) {
	folder, err := MapFolder(mapID)
	if err != nil {
		return nil, err
	}

	byTile := make(map[Pos][]chunk.Chunk)
	for _, c := range message.Chunks {
		pos := PosOf(c.Pos)
		byTile[pos] = append(byTile[pos], c)
	}

	s.changing.Lock()
	defer s.changing.Unlock()

	var changed []Pos
	for pos, chunks := range byTile {
		// The message may have been sent again while this was waiting, and newer ones after it
		if err := ctx.Err(); err != nil {
			return changed, err
		}
		replacements := chunk.Message{MinY: message.MinY, Chunks: chunks}
		replaced, err := s.replaceInTile(ctx, tilePath(folder, pos), replacements)
		if err != nil {
			return changed, errslog.Wrap(err, "replace chunks in tile", "map", mapID, "x", pos.X, "z", pos.Z)
		}
		if replaced {
			changed = append(changed, pos)
		}
	}
	return changed, nil
}

// replaceInTile replaces some of a tile's chunks, and returns whether that changed it
func (s *Store) replaceInTile(ctx context.Context, file string, replacements chunk.Message) (bool, error) {
	before, err := s.folder.Read(file)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return false, err
	}
	existing, err := existingChunks(ctx, file, before)
	if err != nil {
		return false, err
	}

	after, err := chunk.Marshal(merge(existing, replacements))
	if err != nil {
		return false, err
	}
	if bytes.Equal(before, after) {
		return false, nil
	}
	return true, s.folder.Replace(file, after)
}

// existingChunks returns the chunks in a tile's file, or none if it isn't stored yet. A damaged
// tile has none either, as an import can put them back, but refusing to replace it would stop the
// import. One in another version of the format isn't damaged, so that's an error.
func existingChunks(ctx context.Context, file string, data []byte) (chunk.Message, error) {
	if data == nil {
		return chunk.Message{}, nil
	}

	message, err := chunk.Unmarshal(data)
	if errors.Is(err, chunk.ErrVersion) {
		return chunk.Message{}, err
	}
	if err != nil {
		slog.WarnContext(ctx, "replacing a damaged tile, so import the map again if there's a gap",
			"file", file, "error", err)
		return chunk.Message{}, nil
	}
	return message, nil
}

// merge returns a tile's chunks with any replacements, from north to south, then from west to east.
func merge(existing, replacements chunk.Message) chunk.Message {
	if len(existing.Chunks) == 0 {
		existing.MinY = replacements.MinY
	}

	chunks := make(map[chunk.Pos]chunk.Chunk)
	for _, c := range slices.Concat(existing.Chunks, replacements.Chunks) {
		chunks[c.Pos] = c
	}
	return chunk.Message{
		// They only differ if the world's height has changed
		MinY: min(existing.MinY, replacements.MinY),
		Chunks: slices.SortedFunc(maps.Values(chunks), func(a, b chunk.Chunk) int {
			return cmp.Or(cmp.Compare(a.Pos.Z, b.Pos.Z), cmp.Compare(a.Pos.X, b.Pos.X))
		}),
	}
}

// MapFolder returns the folder that a map's kept in, in the storage folder. It returns ErrMapID if
// the ID can't be used.
func MapFolder(id string) (string, error) {
	if !mapID.MatchString(id) {
		return "", fmt.Errorf("%w: %q", ErrMapID, id)
	}
	return path.Join("maps", id), nil
}

// tilePath returns a tile's path in its map's folder, e.g. r.-1.0/t.-4.3.gz. Regions have the same
// numbers as the game's own files.
func tilePath(folder string, pos Pos) string {
	region := fmt.Sprintf("r.%d.%d", floorDiv(pos.X, regionTilesWide), floorDiv(pos.Z, regionTilesWide))
	return path.Join(folder, region, fmt.Sprintf("t.%d.%d.gz", pos.X, pos.Z))
}
