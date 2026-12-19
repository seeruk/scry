// Package maplist keeps the list of maps that the connector sends, which are the ones that
// visitors can see, with the names of their dimensions.
package maplist

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"regexp"
	"slices"
	"sync"

	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
)

// listFile is where the list is kept, in the storage folder
const listFile = "maps.json"

// Format is the version of the format that the list is sent and stored in
const Format = 1

var (
	// ErrFormat is returned for a list in another version of the format.
	ErrFormat = errors.New("unsupported version of the list of maps' format")
	// ErrDamaged is returned for a list that isn't one at all, or has a map that can't be used.
	ErrDamaged = errors.New("not a list of maps")
)

// Map is one of the maps that visitors can see.
type Map struct {
	// ID identifies the map, and is the name of its folder.
	ID string `json:"id"`
	// Name is the map's name, as visitors see it.
	Name string `json:"name"`
	// Dimension is the server's dimension that it's a map of, e.g. "minecraft:the_nether".
	Dimension string `json:"dimension"`
	// Kind is which of its dimension's blocks are on it.
	Kind Kind `json:"kind"`
	// Scale is how far apart things are in its dimension, compared to others. Its X and Z, times
	// its scale, are where the same place is in a dimension with a scale of 1.
	Scale float64 `json:"scale"`
	// Lighting is how the map is lit.
	Lighting Lighting `json:"lighting"`
}

// Dimension is the name of a dimension that the connector's config names.
type Dimension struct {
	// ID identifies the dimension, e.g. "minecraft:the_nether".
	ID string `json:"id"`
	// Name is the dimension's name, as visitors see it.
	Name string `json:"name"`
}

// Kind is which of a dimension's blocks are on a map.
type Kind string

const (
	// Surface is a map of what daylight reaches or can be seen from the sky.
	Surface Kind = "surface"
	// Cave is a map of everything that touches air or a fluid, however deep it is.
	Cave Kind = "cave"
)

// Lighting is how a map is lit, from its dimension in the game.
type Lighting struct {
	// BlockLightColour is the colour of light from blocks, e.g. "#ffd88c".
	BlockLightColour string `json:"block_light_colour"`
	// Day is how daylight changes through the day, which is nil if it's always the same.
	Day *Day `json:"day,omitempty"`
}

// Day is how strong daylight is through a day, and its colour, at times spread evenly through it,
// from its start.
type Day struct {
	// Clock is the ID of the server's clock that the day follows, e.g. "minecraft:overworld".
	Clock string `json:"clock"`
	// Ticks is how long the day is, in the clock's ticks.
	Ticks int `json:"ticks"`
	// Strengths is how strong daylight is at each time, from 0 to 1.
	Strengths []float64 `json:"strengths"`
	// Colours is daylight's colour at each time, e.g. "#7a7aff".
	Colours []string `json:"colours"`
}

// colour matches a colour as the connector sends it
var colour = regexp.MustCompile(`^#[0-9a-f]{6}$`)

// Store keeps the list of maps as a file.
type Store struct {
	folder *storage.Folder

	// Held while the list is read or changed
	mu sync.Mutex
	// list is nil until it's first needed
	list *list
}

// list is the list of maps as the connector sends it
type list struct {
	Format int   `json:"format"`
	Maps   []Map `json:"maps"`
	// Dimensions is the names of the maps' dimensions that the connector's config names, which
	// connectors didn't always send.
	Dimensions []Dimension `json:"dimensions"`
}

// NewStore returns a store that keeps the list in folder.
func NewStore(folder *storage.Folder) *Store {
	return &Store{folder: folder}
}

// List returns the maps that visitors can see, in the order the connector sent them, which is none
// until it's sent them.
func (s *Store) List() ([]Map, error) {
	stored, err := s.stored()
	if err != nil {
		return nil, err
	}
	return stored.Maps, nil
}

// DimensionNames returns the names of the maps' dimensions that the connector's config names, by
// their IDs.
func (s *Store) DimensionNames() (map[string]string, error) {
	stored, err := s.stored()
	if err != nil {
		return nil, err
	}
	names := make(map[string]string, len(stored.Dimensions))
	for _, dimension := range stored.Dimensions {
		names[dimension.ID] = dimension.Name
	}
	return names, nil
}

// stored returns the list, reading it the first time it's needed
func (s *Store) stored() (*list, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.list != nil {
		return s.list, nil
	}
	data, err := s.folder.Read(listFile)
	if errors.Is(err, fs.ErrNotExist) {
		return &list{Maps: []Map{}}, nil
	}
	if err != nil {
		return nil, err
	}
	if s.list, err = parse(data); err != nil {
		return nil, err
	}
	return s.list, nil
}

// Get returns a map that visitors can see, and whether there is one with that ID.
func (s *Store) Get(id string) (Map, bool, error) {
	maps, err := s.List()
	if err != nil {
		return Map{}, false, err
	}
	index := slices.IndexFunc(maps, func(m Map) bool { return m.ID == id })
	if index < 0 {
		return Map{}, false, nil
	}
	return maps[index], true, nil
}

// Has returns whether visitors can see a map.
func (s *Store) Has(id string) (bool, error) {
	_, has, err := s.Get(id)
	return has, err
}

// Replace stores a list, as the connector sends it, replacing the one that was there. It returns
// ErrFormat if it's in another version of the format, or ErrDamaged if it's not a list of maps.
func (s *Store) Replace(data []byte) error {
	parsed, err := parse(data)
	if err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.folder.Replace(listFile, data); err != nil {
		return err
	}
	s.list = parsed
	return nil
}

func parse(data []byte) (*list, error) {
	var parsed list
	if err := json.Unmarshal(data, &parsed); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	if parsed.Format != Format {
		return nil, fmt.Errorf("%w: %d", ErrFormat, parsed.Format)
	}
	if parsed.Maps == nil {
		return nil, fmt.Errorf("%w: it has no maps field", ErrDamaged)
	}
	for _, d := range parsed.Dimensions {
		if d.ID == "" || d.Name == "" {
			return nil, fmt.Errorf("%w: a dimension has no ID or name", ErrDamaged)
		}
	}
	for _, m := range parsed.Maps {
		if _, err := tile.MapFolder(m.ID); err != nil {
			return nil, fmt.Errorf("%w: %w", ErrDamaged, err)
		}
		if m.Name == "" || m.Scale <= 0 {
			return nil, fmt.Errorf("%w: %q has no name or scale", ErrDamaged, m.ID)
		}
		if m.Kind != Surface && m.Kind != Cave {
			return nil, fmt.Errorf("%w: %q is of an unknown kind, %q", ErrDamaged, m.ID, m.Kind)
		}
		if !isLighting(m.Lighting) {
			return nil, fmt.Errorf("%w: %q has no lighting, or lighting that can't be used", ErrDamaged, m.ID)
		}
	}
	return &parsed, nil
}

func isLighting(l Lighting) bool {
	if !colour.MatchString(l.BlockLightColour) {
		return false
	}
	if l.Day == nil {
		return true
	}
	day := l.Day
	if day.Clock == "" || day.Ticks <= 0 || len(day.Strengths) == 0 || len(day.Colours) != len(day.Strengths) {
		return false
	}
	return !slices.ContainsFunc(day.Colours, func(c string) bool { return !colour.MatchString(c) })
}
