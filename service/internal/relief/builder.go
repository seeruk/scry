package relief

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"sync"
	"time"

	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
)

const (
	// batchDelay is how long changes are gathered for before they're built, so that the levels above
	// are built once for all the tiles that changed close together
	batchDelay = 2 * time.Second
	// builtFile has what the reliefs were last built from, which is how it's known that they're
	// out of date
	builtFile = "reliefs.json"
	// drawing is the version of how reliefs are drawn from tiles. Raise it when that changes, so every
	// relief is built again, even though their format hasn't changed.
	drawing = 1
)

// Changed is told which of a map's reliefs are different, once they've been built.
type Changed func(mapID string, positions []Pos)

// Builder builds reliefs in the background from tiles that have changed, and the levels above them.
type Builder struct {
	tiles   *tile.Store
	looks   *looks.Store
	reliefs *Store
	folder  *storage.Folder
	changed Changed
	wake    chan struct{}

	// Held while changing what's outdated
	mu sync.Mutex
	// outdated has the tiles of each map that need their reliefs built again
	outdated map[string]map[tile.Pos]bool
	// checkLooks is true when the asset pack or biomes might have changed
	checkLooks bool

	// colours is only used while building, and is nil until it's needed
	colours *Colours
}

// builtFrom is what reliefs were built from
type builtFrom struct {
	Format    int    `json:"format"`
	Drawing   int    `json:"drawing"`
	AssetPack string `json:"assetPack"`
	Biomes    string `json:"biomes"`
}

// NewBuilder returns a builder of reliefs from tiles, with the colours from looks, which keeps what
// they were built from in folder, and tells changed about each map's reliefs that are different. It
// checks the looks once it starts running, as they may have changed while it wasn't.
func NewBuilder(
	tiles *tile.Store, looks *looks.Store, reliefs *Store, folder *storage.Folder, changed Changed,
) *Builder {
	builder := &Builder{
		tiles:    tiles,
		looks:    looks,
		reliefs:  reliefs,
		folder:   folder,
		changed:  changed,
		wake:     make(chan struct{}, 1),
		outdated: map[string]map[tile.Pos]bool{},
	}
	builder.CheckLooks()
	return builder
}

// Outdate has the reliefs of the tiles that chunks are in built again, along with those above them.
func (b *Builder) Outdate(mapID string, chunks []chunk.Chunk) {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.outdated[mapID] == nil {
		b.outdated[mapID] = map[tile.Pos]bool{}
	}
	for _, c := range chunks {
		b.outdated[mapID][tile.PosOf(c.Pos)] = true
	}
	b.wakeUp()
}

// CheckLooks has every relief built again if the asset pack or biomes are different from the ones
// they were built from, as their colours come from them.
func (b *Builder) CheckLooks() {
	b.mu.Lock()
	defer b.mu.Unlock()

	b.checkLooks = true
	b.wakeUp()
}

func (b *Builder) wakeUp() {
	select {
	case b.wake <- struct{}{}:
	default:
	}
}

// Run builds reliefs whenever they're outdated, until ctx is cancelled.
func (b *Builder) Run(ctx context.Context) error {
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-b.wake:
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(batchDelay):
		}

		if err := b.build(ctx); err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "couldn't build reliefs, so if they're wrong, delete the world's "+builtFile+
				" and restart", "error", err)
		}
	}
}

// build builds the reliefs that are outdated, and every one if the looks have changed
func (b *Builder) build(ctx context.Context) error {
	b.mu.Lock()
	outdated, checkLooks := b.outdated, b.checkLooks
	b.outdated, b.checkLooks = map[string]map[tile.Pos]bool{}, false
	b.mu.Unlock()

	var changed *builtFrom
	if checkLooks {
		var err error
		if changed, err = b.changedLooks(); err != nil {
			return err
		}
	}
	if changed != nil {
		b.colours = nil
		var err error
		if outdated, err = b.everyTile(); err != nil {
			return err
		}
	}
	if b.colours == nil {
		colours, err := b.loadColours()
		if errors.Is(err, fs.ErrNotExist) {
			// Every relief is built once they're there, as they're different from before
			return nil
		}
		if err != nil {
			return err
		}
		b.colours = colours
	}

	start := time.Now()
	for mapID, tiles := range outdated {
		if err := b.buildMap(ctx, mapID, tiles, changed != nil); err != nil {
			return errslog.Wrap(err, "build reliefs", "map", mapID)
		}
		slog.DebugContext(ctx, "built reliefs", "map", mapID, "tiles", len(tiles), "after", time.Since(start))
	}
	if changed == nil {
		return nil
	}
	slog.InfoContext(ctx, "built every relief again, as what they're built from changed", "after", time.Since(start))
	data, err := json.Marshal(changed)
	if err != nil {
		return err
	}
	return b.folder.Replace(builtFile, data)
}

// changedLooks returns what reliefs would be built from now, if it's different from last time. It
// returns nil if it's the same, or if there's no asset pack or biomes yet.
func (b *Builder) changedLooks() (*builtFrom, error) {
	assetPack, err := b.looks.AssetPackHash()
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	biomes, err := b.looks.BiomesHash()
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	now := builtFrom{Format: version, Drawing: drawing, AssetPack: assetPack, Biomes: biomes}
	var last builtFrom
	data, err := b.folder.Read(builtFile)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	// A damaged file is the same as none, so everything's built again
	if err == nil && json.Unmarshal(data, &last) == nil && last == now {
		return nil, nil
	}
	return &now, nil
}

// everyTile returns every tile of every map
func (b *Builder) everyTile() (map[string]map[tile.Pos]bool, error) {
	ids, err := b.tiles.Maps()
	if err != nil {
		return nil, err
	}

	every := map[string]map[tile.Pos]bool{}
	for _, id := range ids {
		positions, err := b.tiles.Positions(id)
		if err != nil {
			return nil, err
		}
		every[id] = map[tile.Pos]bool{}
		for _, pos := range positions {
			every[id][pos] = true
		}
	}
	return every, nil
}

// loadColours works out how blocks look from the asset pack and biomes. It returns fs.ErrNotExist
// if either isn't there yet.
func (b *Builder) loadColours() (*Colours, error) {
	pack, err := b.looks.OpenAssetPack()
	if err != nil {
		return nil, err
	}
	defer pack.Close() //nolint:errcheck // It's only been read

	info, err := pack.Stat()
	if err != nil {
		return nil, err
	}
	zipped, err := zip.NewReader(pack, info.Size())
	if err != nil {
		return nil, errslog.Wrap(err, "open asset pack")
	}

	biomes, err := b.looks.OpenBiomes()
	if err != nil {
		return nil, err
	}
	defer biomes.Close() //nolint:errcheck // It's only been read

	biomesJSON, err := io.ReadAll(biomes)
	if err != nil {
		return nil, err
	}
	return LoadColours(zipped, biomesJSON)
}

// buildMap builds the reliefs of a map's tiles, then the levels above them, and says which are
// different after each level, and if it stops early. A relief is only made from the four below it,
// so it's only built again when one of them is different, unless `everyLevel` is true. That's for
// when every relief is built again, as one that comes out the same then may be from a build that
// stopped part way, before the levels above it were built.
func (b *Builder) buildMap(ctx context.Context, mapID string, tiles map[tile.Pos]bool, everyLevel bool) error {
	var changed []Pos
	defer func() { b.tellChanged(mapID, changed) }()

	above := map[Pos]bool{}
	for pos := range tiles {
		if err := ctx.Err(); err != nil {
			return err
		}
		different, err := b.buildFromTile(ctx, mapID, pos)
		if err != nil {
			return err
		}
		if different {
			changed = append(changed, PosOfTile(pos))
		}
		if different || everyLevel {
			above[PosOfTile(pos).Above()] = true
		}
	}
	b.tellChanged(mapID, changed)
	changed = nil

	for range MaxLevel {
		next := map[Pos]bool{}
		for pos := range above {
			if err := ctx.Err(); err != nil {
				return err
			}
			different, err := b.buildFromQuarters(mapID, pos)
			if err != nil {
				return err
			}
			if different {
				changed = append(changed, pos)
			}
			if different || everyLevel {
				next[pos.Above()] = true
			}
		}
		b.tellChanged(mapID, changed)
		changed = nil
		above = next
	}
	return nil
}

// tellChanged tells `changed` about some of a map's reliefs that are different, if there are any
func (b *Builder) tellChanged(mapID string, positions []Pos) {
	if len(positions) > 0 {
		b.changed(mapID, positions)
	}
}

// buildFromTile builds a tile's relief if there's a tile, and returns whether the relief changed
func (b *Builder) buildFromTile(ctx context.Context, mapID string, pos tile.Pos) (bool, error) {
	data, err := b.tiles.Read(mapID, pos)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	message, err := chunk.Unmarshal(data)
	if err != nil {
		slog.WarnContext(ctx, "left out a damaged tile's relief", "map", mapID, "x", pos.X, "z", pos.Z, "error", err)
		return false, nil
	}
	return b.reliefs.Replace(mapID, PosOfTile(pos), FromTile(pos, message, b.colours))
}

// buildFromQuarters builds a relief from the four below it, and returns whether it's different
func (b *Builder) buildFromQuarters(mapID string, pos Pos) (bool, error) {
	var quarters [4]*Relief
	for i, quarter := range pos.Quarters() {
		var err error
		if quarters[i], err = b.reliefs.load(mapID, quarter); err != nil {
			return false, err
		}
	}
	return b.reliefs.Replace(mapID, pos, Shrink(quarters))
}
