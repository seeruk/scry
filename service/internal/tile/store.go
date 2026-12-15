package tile

import (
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

	var positions []Pos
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
			if _, err := fmt.Sscanf(file.Name(), "t.%d.%d.gz", &pos.X, &pos.Z); err == nil && !file.IsDir() {
				positions = append(positions, pos)
			}
		}
	}
	return positions, nil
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
// tile's chunks are kept. If it returns an error, some of the message's tiles may have been stored.
func (s *Store) ReplaceChunks(ctx context.Context, mapID string, message chunk.Message) error {
	folder, err := MapFolder(mapID)
	if err != nil {
		return err
	}

	byTile := make(map[Pos][]chunk.Chunk)
	for _, c := range message.Chunks {
		pos := PosOf(c.Pos)
		byTile[pos] = append(byTile[pos], c)
	}

	s.changing.Lock()
	defer s.changing.Unlock()

	for pos, chunks := range byTile {
		// The message may have been sent again while this was waiting, and newer ones after it
		if err := ctx.Err(); err != nil {
			return err
		}
		replacements := chunk.Message{MinY: message.MinY, Chunks: chunks}
		if err := s.replaceInTile(ctx, tilePath(folder, pos), replacements); err != nil {
			return errslog.Wrap(err, "replace chunks in tile", "map", mapID, "x", pos.X, "z", pos.Z)
		}
	}
	return nil
}

func (s *Store) replaceInTile(ctx context.Context, file string, replacements chunk.Message) error {
	existing, err := s.existingChunks(ctx, file)
	if err != nil {
		return err
	}

	data, err := chunk.Marshal(merge(existing, replacements))
	if err != nil {
		return err
	}
	return s.folder.Replace(file, data)
}

// existingChunks returns a tile's chunks, or none if it isn't stored yet. A damaged tile has none
// either, as an import can put them back, but refusing to replace it would stop the import. One from
// a newer version of the service isn't damaged, so that's an error.
func (s *Store) existingChunks(ctx context.Context, file string) (chunk.Message, error) {
	data, err := s.folder.Read(file)
	if errors.Is(err, fs.ErrNotExist) {
		return chunk.Message{}, nil
	}
	if err != nil {
		return chunk.Message{}, err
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
