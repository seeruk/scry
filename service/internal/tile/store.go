package tile

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"maps"
	"os"
	"path"
	"regexp"
	"slices"
	"sync"

	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/chunk"
)

// ErrMapID is returned for a map ID that can't be used.
var ErrMapID = errors.New("map IDs can only have a to z, 0 to 9, - and _")

var mapID = regexp.MustCompile(`^[a-z0-9_-]+$`)

// Store keeps tiles as files, in folders for each map and region. Each file is a chunk.Message with
// all of the tile's chunks.
type Store struct {
	root *os.Root
	// Held while changing a tile, so that two changes to one can't undo each other
	changing sync.Mutex
}

// OpenStore returns a store that keeps its tiles in folder, making the folder if there isn't one.
func OpenStore(folder string) (*Store, error) {
	if err := os.MkdirAll(folder, 0o750); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(folder)
	if err != nil {
		return nil, err
	}
	return &Store{root: root}, nil
}

// Read returns a tile as it's stored, which is a chunk.Message from chunk.Marshal. It returns
// fs.ErrNotExist if none of the tile has been explored.
func (s *Store) Read(mapID string, pos Pos) ([]byte, error) {
	folder, err := mapFolder(mapID)
	if err != nil {
		return nil, err
	}
	return s.root.ReadFile(tilePath(folder, pos))
}

// ReplaceChunks stores a message's chunks, replacing any that the map already has. The rest of each
// tile's chunks are kept. If it returns an error, some of the message's tiles may have been stored.
func (s *Store) ReplaceChunks(ctx context.Context, mapID string, message chunk.Message) error {
	folder, err := mapFolder(mapID)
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
	return s.write(file, data)
}

// existingChunks returns a tile's chunks, or none if it isn't stored yet. A damaged tile has none
// either, as an import can put them back, but refusing to replace it would stop the import. One from
// a newer version of the service isn't damaged, so that's an error.
func (s *Store) existingChunks(ctx context.Context, file string) (chunk.Message, error) {
	data, err := s.root.ReadFile(file)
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

// write swaps the file in once it's complete, so it's never read half written. The last few can
// still go back to how they were after a power cut, until the map's next import.
func (s *Store) write(file string, data []byte) error {
	if err := s.root.MkdirAll(path.Dir(file), 0o750); err != nil {
		return err
	}

	unfinished := file + ".tmp"
	if err := s.writeSynced(unfinished, data); err != nil {
		return err
	}
	return s.root.Rename(unfinished, file)
}

// writeSynced only returns once the file's on the disk, not just in memory.
func (s *Store) writeSynced(file string, data []byte) error {
	out, err := s.root.Create(file)
	if err != nil {
		return err
	}

	_, err = out.Write(data)
	return errors.Join(err, out.Sync(), out.Close())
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

func mapFolder(id string) (string, error) {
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
