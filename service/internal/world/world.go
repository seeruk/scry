// Package world keeps the worlds that the service shows, each with what's stored for it.
package world

import (
	"github.com/seeruk/scry/service/internal/clock"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
)

// World is one of the worlds that the service shows, with what's stored for it.
type World struct {
	// ID identifies the world, and is the name of its folder.
	ID string
	// Name is the world's name, as visitors see it.
	Name string
	// Key is the secret that the world's connector is known by, which is empty if it hasn't one.
	Key string
	// Archived is whether the world is no longer played, so its connector is refused.
	Archived bool

	Clocks  *clock.Store
	Maps    *maplist.Store
	Tiles   *tile.Store
	Looks   *looks.Store
	Reliefs *relief.Store
	// ReliefBuilder builds the world's reliefs again when its tiles or looks change.
	ReliefBuilder *relief.Builder
}

// New returns a world with what's stored for it in folder. Its ID, name, key, and whether it's
// archived are as they are in the service's config.
func New(id, name, key string, archived bool, folder *storage.Folder) *World {
	tileStore := tile.NewStore(folder)
	looksStore := looks.NewStore(folder)
	reliefStore := relief.NewStore(folder)
	return &World{
		ID:            id,
		Name:          name,
		Key:           key,
		Archived:      archived,
		Clocks:        clock.NewStore(),
		Maps:          maplist.NewStore(folder),
		Tiles:         tileStore,
		Looks:         looksStore,
		Reliefs:       reliefStore,
		ReliefBuilder: relief.NewBuilder(tileStore, looksStore, reliefStore, folder),
	}
}

// List is the worlds that the service shows, in the order of its config.
type List struct {
	worlds []*World
	byID   map[string]*World
}

// NewList returns a list of worlds, in the order they're given. Their IDs must be unique.
func NewList(worlds ...*World) *List {
	byID := make(map[string]*World, len(worlds))
	for _, world := range worlds {
		byID[world.ID] = world
	}
	return &List{worlds: worlds, byID: byID}
}

// All returns every world, in order.
func (l *List) All() []*World {
	return l.worlds
}

// Get returns the world with an ID, and whether there is one.
func (l *List) Get(id string) (*World, bool) {
	world, ok := l.byID[id]
	return world, ok
}
