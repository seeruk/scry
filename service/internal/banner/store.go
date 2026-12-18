// Package banner keeps banner markers: the named banners that can be seen on each map.
package banner

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"maps"
	"path"
	"slices"
	"sync"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
)

const (
	bannersFile = "banners.json"
	chunkWidth  = 16
)

// errDamaged is returned for a map's file that can't be read as banners
var errDamaged = errors.New("damaged banners")

// Banner is a named banner that can be seen on a map.
type Banner struct {
	// X, Y, and Z are where the banner is in the world.
	X int `json:"x"`
	Y int `json:"y"`
	Z int `json:"z"`
	// Colour is the name of the banner's base colour, e.g. "light_blue".
	Colour string `json:"colour"`
	// Name is the banner's name, as plain text.
	Name string `json:"name"`
}

// storedChunk is a chunk's banners as they're kept in a map's file
type storedChunk struct {
	X       int      `json:"x"`
	Z       int      `json:"z"`
	Banners []Banner `json:"banners"`
}

// Store keeps each map's banners in a file in the map's folder, by the chunks they're in, and tells
// listeners when any of them change.
type Store struct {
	folder *storage.Folder
	// Held while changing banners, and while listeners are added, removed, or told
	mu        sync.Mutex
	listeners map[chan struct{}]bool
}

// NewStore returns a store that keeps its files in folder.
func NewStore(folder *storage.Folder) *Store {
	return &Store{folder: folder, listeners: map[chan struct{}]bool{}}
}

// Map returns a map's banners, from north to south, then from west to east, by their chunks, which
// are none if its file is damaged. It returns tile.ErrMapID if the map's ID can't be used.
func (s *Store) Map(mapID string) ([]Banner, error) {
	file, err := mapFile(mapID)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	byChunk, err := s.read(file)
	if errors.Is(err, errDamaged) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var banners []Banner
	for _, stored := range sortedChunks(byChunk) {
		banners = append(banners, stored.Banners...)
	}
	return banners, nil
}

// ReplaceChunks stores the banners in a message's chunks, replacing any that the map had in them,
// and tells listeners if that changes any. A damaged file is replaced with only the message's
// banners. It returns tile.ErrMapID if the map's ID can't be used.
func (s *Store) ReplaceChunks(ctx context.Context, mapID string, message chunk.Message) error {
	file, err := mapFile(mapID)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	byChunk, err := s.read(file)
	if errors.Is(err, errDamaged) {
		// Refusing to replace it would stop the import, which can put the rest back
		slog.WarnContext(ctx, "replacing damaged banners, so import the map again if any are missing",
			"file", file, "error", err)
		byChunk, err = map[chunk.Pos][]Banner{}, nil
	}
	if err != nil {
		return err
	}
	changed := false
	for _, c := range message.Chunks {
		banners := bannersIn(c)
		changed = changed || !slices.Equal(byChunk[c.Pos], banners)
		byChunk[c.Pos] = banners
		if len(banners) == 0 {
			delete(byChunk, c.Pos)
		}
	}
	if !changed {
		return nil
	}

	// Encoding plain fields can't fail
	data, _ := json.Marshal(sortedChunks(byChunk))
	if err := s.folder.Replace(file, data); err != nil {
		return err
	}
	s.tell()
	return nil
}

// Listen returns a channel that's sent to when any banners change, and a function that stops it.
// Changes that come before the last is received are sent as one.
func (s *Store) Listen() (<-chan struct{}, func()) {
	s.mu.Lock()
	defer s.mu.Unlock()

	changed := make(chan struct{}, 1)
	s.listeners[changed] = true
	return changed, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.listeners, changed)
	}
}

// read returns a map's banners by their chunks, or errDamaged if its file can't be read as them.
// s.mu must be held.
func (s *Store) read(file string) (map[chunk.Pos][]Banner, error) {
	byChunk := map[chunk.Pos][]Banner{}
	data, err := s.folder.Read(file)
	if errors.Is(err, fs.ErrNotExist) {
		return byChunk, nil
	}
	if err != nil {
		return nil, err
	}

	var stored []storedChunk
	if err := json.Unmarshal(data, &stored); err != nil {
		return nil, fmt.Errorf("%w: %w", errDamaged, err)
	}
	for _, c := range stored {
		byChunk[chunk.Pos{X: c.X, Z: c.Z}] = c.Banners
	}
	return byChunk, nil
}

// tell tells each listener that banners have changed, unless it's yet to hear of the last change.
// s.mu must be held.
func (s *Store) tell() {
	for listener := range s.listeners {
		select {
		case listener <- struct{}{}:
		default:
		}
	}
}

// bannersIn returns a chunk's banners, with where each is in the world
func bannersIn(c chunk.Chunk) []Banner {
	banners := make([]Banner, 0, len(c.Banners))
	for _, banner := range c.Banners {
		block := c.Blocks[banner.Block]
		banners = append(banners, Banner{
			X:      c.Pos.X*chunkWidth + block.X,
			Y:      block.Y,
			Z:      c.Pos.Z*chunkWidth + block.Z,
			Colour: banner.Colour,
			Name:   banner.Name,
		})
	}
	return banners
}

// sortedChunks returns chunks' banners from north to south, then from west to east
func sortedChunks(byChunk map[chunk.Pos][]Banner) []storedChunk {
	positions := slices.SortedFunc(maps.Keys(byChunk), func(a, b chunk.Pos) int {
		return cmp.Or(cmp.Compare(a.Z, b.Z), cmp.Compare(a.X, b.X))
	})
	stored := make([]storedChunk, 0, len(positions))
	for _, pos := range positions {
		stored = append(stored, storedChunk{X: pos.X, Z: pos.Z, Banners: byChunk[pos]})
	}
	return stored
}

// mapFile returns the path of a map's file in the storage folder. It returns tile.ErrMapID if the
// map's ID can't be used.
func mapFile(mapID string) (string, error) {
	folder, err := tile.MapFolder(mapID)
	if err != nil {
		return "", err
	}
	return path.Join(folder, bannersFile), nil
}
