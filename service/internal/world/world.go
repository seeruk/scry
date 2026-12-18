// Package world keeps the worlds that the service shows, each with what's stored for it.
package world

import (
	"github.com/seeruk/scry/service/internal/change"
	"github.com/seeruk/scry/service/internal/face"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/status"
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

	// Status has what's live on the world's server, e.g. its players.
	Status  *status.Store
	Faces   *face.Store
	Maps    *maplist.Store
	Tiles   *tile.Store
	Looks   *looks.Store
	Reliefs *relief.Store
	// ReliefBuilder builds the world's reliefs again when its tiles or looks change.
	ReliefBuilder *relief.Builder
	// Changes has when the world's tiles and reliefs have changed.
	Changes *change.Feed
}

// New returns a world with what's stored for it in folder. Its ID, name, key, whether it's
// archived, and what's shown of its players are as they are in the service's config.
func New(id, name, key string, archived bool, shown status.Shown, folder *storage.Folder) *World {
	tileStore := tile.NewStore(folder)
	looksStore := looks.NewStore(folder)
	faceStore := face.NewStore(folder, looksStore.OpenAssetPack)
	reliefStore := relief.NewStore(folder)
	changes := change.NewFeed(func() (map[change.Spot]int64, error) {
		return storedTimes(tileStore, reliefStore)
	})
	return &World{
		ID:            id,
		Name:          name,
		Key:           key,
		Archived:      archived,
		Status:        status.NewStore(shown, faceStore.DefaultSkins),
		Faces:         faceStore,
		Maps:          maplist.NewStore(folder),
		Tiles:         tileStore,
		Looks:         looksStore,
		Reliefs:       reliefStore,
		ReliefBuilder: relief.NewBuilder(tileStore, looksStore, reliefStore, folder, publishReliefs(changes)),
		Changes:       changes,
	}
}

// PublishChangedTiles tells pages that some of a map's tiles have changed.
func (w *World) PublishChangedTiles(mapID string, tiles []tile.Pos) {
	if len(tiles) == 0 {
		return
	}

	positions := make([]change.Pos, 0, len(tiles))
	for _, pos := range tiles {
		positions = append(positions, change.Pos{X: pos.X, Z: pos.Z})
	}
	w.Changes.Publish(change.Tiles, mapID, 0, positions)
}

// publishReliefs returns what tells pages that reliefs have changed, with each level's together
func publishReliefs(changes *change.Feed) relief.Changed {
	return func(mapID string, reliefs []relief.Pos) {
		byLevel := map[int][]change.Pos{}
		for _, pos := range reliefs {
			byLevel[pos.Level] = append(byLevel[pos.Level], change.Pos{X: pos.X, Z: pos.Z})
		}
		for level, positions := range byLevel {
			changes.Publish(change.Reliefs, mapID, level, positions)
		}
	}
}

// storedTimes returns when each tile and relief of every map was last written
func storedTimes(tiles *tile.Store, reliefs *relief.Store) (map[change.Spot]int64, error) {
	ids, err := tiles.Maps()
	if err != nil {
		return nil, err
	}

	times := map[change.Spot]int64{}
	for _, id := range ids {
		tileTimes, err := tiles.Times(id)
		if err != nil {
			return nil, err
		}
		for pos, at := range tileTimes {
			times[change.Spot{Kind: change.Tiles, MapID: id, Pos: change.Pos{X: pos.X, Z: pos.Z}}] = at.UnixMilli()
		}

		reliefTimes, err := reliefs.Times(id)
		if err != nil {
			return nil, err
		}
		for pos, at := range reliefTimes {
			spot := change.Spot{Kind: change.Reliefs, MapID: id, Level: pos.Level, Pos: change.Pos{X: pos.X, Z: pos.Z}}
			times[spot] = at.UnixMilli()
		}
	}
	return times, nil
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
