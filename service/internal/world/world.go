// Package world keeps the worlds that the service shows, each with what's stored for it.
package world

import (
	"github.com/seeruk/scry/service/internal/banner"
	"github.com/seeruk/scry/service/internal/change"
	"github.com/seeruk/scry/service/internal/face"
	"github.com/seeruk/scry/service/internal/layer"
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
	// ShowsBanners is whether visitors can see the named banners that its connector sends.
	ShowsBanners bool
	// ShowsLayers is whether visitors can see the layers of areas that its connector sends.
	ShowsLayers bool
	// Listing is how visitors see the world's maps and layers, where it differs from what its
	// connector sends.
	Listing Listing

	// Status has what's live on the world's server, e.g. its players.
	Status  *status.Store
	Faces   *face.Store
	Maps    *maplist.Store
	Tiles   *tile.Store
	Looks   *looks.Store
	Reliefs *relief.Store
	Banners *banner.Store
	Layers  *layer.Store
	// ReliefBuilder builds the world's reliefs again when its tiles or looks change.
	ReliefBuilder *relief.Builder
	// Changes has when the world's tiles and reliefs have changed.
	Changes *change.Feed
}

// Listing is how visitors see a world's maps and layers, from the service's config, over what its
// connector sends.
type Listing struct {
	// Accent is the colour of selected controls, e.g. "#a4cc87", which is empty for the page's own.
	Accent string
	// Maps has the names and accents of maps, by their IDs.
	Maps map[string]MapListing
	// DimensionNames has the names of dimensions, by their IDs.
	DimensionNames map[string]string
	// Layers has the names and colours of layers, by their IDs.
	Layers map[string]LayerListing
}

// MapListing is how visitors see one of a world's maps. Anything that's empty is left as it is.
type MapListing struct {
	// Name is the map's name.
	Name string
	// Accent is the colour of selected controls while it's shown, e.g. "#d97878".
	Accent string
}

// LayerListing is how visitors see one of a world's layers. Anything that's empty is left as it is.
type LayerListing struct {
	// Name is the layer's name.
	Name string
	// Colour is the layer's colour, e.g. "#4fa3e0".
	Colour string
}

// New returns a world with what's stored for it in folder. Its ID, name, key, whether it's
// archived, what's shown of its players, whether its banners and layers are shown, and its listing
// are as they are in the service's config.
func New(
	id, name, key string, archived bool, shown status.Shown, showsBanners, showsLayers bool, listing Listing,
	folder *storage.Folder,
) *World {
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
		ShowsBanners:  showsBanners,
		ShowsLayers:   showsLayers,
		Listing:       listing,
		Status:        status.NewStore(shown, faceStore.DefaultSkins),
		Faces:         faceStore,
		Maps:          maplist.NewStore(folder),
		Tiles:         tileStore,
		Looks:         looksStore,
		Reliefs:       reliefStore,
		Banners:       banner.NewStore(folder),
		Layers:        layer.NewStore(folder),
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
