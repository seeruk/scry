package relief

import (
	"io/fs"
	"maps"
	"slices"
	"testing"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/shoenig/test/must"
)

func TestBuilder(t *testing.T) {
	t.Run("should build the reliefs of tiles that changed, and every level above", func(t *testing.T) {
		b := newBuilder(t, true)
		stored := storeChunk(t, b, chunkAt(-3, 17, "minecraft:stone"))
		b.Outdate("overworld", stored)

		must.NoError(t, b.build(t.Context()))

		pos := PosOfTile(tile.Pos{X: -1, Z: 2})
		for range MaxLevel + 1 {
			relief := loadRelief(t, b, pos)
			must.NotNil(t, relief)
			pos = pos.Above()
		}
		must.Eq(t, there|stoneGrey, loadRelief(t, b, PosOfTile(tile.Pos{X: -1, Z: 2})).Colours[16*Width+5*16])
	})

	t.Run("should build a relief again once its tile has changed", func(t *testing.T) {
		b := newBuilder(t, true)
		b.Outdate("overworld", storeChunk(t, b, chunkAt(0, 0, "minecraft:stone")))
		must.NoError(t, b.build(t.Context()))

		b.Outdate("overworld", storeChunk(t, b, chunkAt(0, 0, "minecraft:grass_block[snowy=false]")))
		must.NoError(t, b.build(t.Context()))

		must.Eq(t, there|grassGreen, loadRelief(t, b, Pos{}).Colours[0])
		must.Eq(t, there|grassGreen, loadRelief(t, b, Pos{Level: 1}).Colours[0])
	})

	t.Run("should only build a level again where one below it is different", func(t *testing.T) {
		b := newBuilder(t, true)
		b.Outdate("overworld", storeChunk(t, b, chunkAt(0, 0, "minecraft:stone")))
		must.NoError(t, b.build(t.Context()))
		must.NoError(t, b.folder.Replace("maps/overworld/reliefs/1/0/0.gz", Marshal(Relief{})))

		// The same as before, so its relief is too
		b.Outdate("overworld", storeChunk(t, b, chunkAt(0, 0, "minecraft:stone")))
		must.NoError(t, b.build(t.Context()))

		must.Eq(t, 0, loadRelief(t, b, Pos{Level: 1}).Colours[0])
	})

	t.Run("should say which reliefs are different once they're built", func(t *testing.T) {
		b := newBuilder(t, true)
		var changed []Pos
		b.changed = func(_ string, positions []Pos) { changed = append(changed, positions...) }
		b.Outdate("overworld", storeChunk(t, b, chunkAt(0, 0, "minecraft:stone")))
		must.NoError(t, b.build(t.Context()))
		must.Len(t, MaxLevel+1, changed)

		changed = nil
		b.Outdate("overworld", storeChunk(t, b, chunkAt(0, 0, "minecraft:stone")))
		must.NoError(t, b.build(t.Context()))
		must.SliceEmpty(t, changed)
	})

	t.Run("should build nothing until there's an asset pack and biomes", func(t *testing.T) {
		b := newBuilder(t, false)
		b.Outdate("overworld", storeChunk(t, b, chunkAt(0, 0, "minecraft:stone")))

		must.NoError(t, b.build(t.Context()))

		must.Nil(t, loadRelief(t, b, Pos{}))
	})

	t.Run("should build every relief once the looks are there, or change", func(t *testing.T) {
		b := newBuilder(t, false)
		storeChunk(t, b, chunkAt(0, 0, "minecraft:grass_block[snowy=false]"))
		storeLooks(t, b, `{"format": 1, "biomes": {}}`)

		b.CheckLooks()
		must.NoError(t, b.build(t.Context()))
		must.NotNil(t, loadRelief(t, b, Pos{}))

		// Plains has a grass colour of its own now
		storeLooks(t, b, `{"format": 1, "biomes": {"minecraft:plains": {"water": "#000000", "grass": "#102030"}}}`)
		b.CheckLooks()
		must.NoError(t, b.build(t.Context()))
		must.Eq(t, there|0x102030, loadRelief(t, b, Pos{}).Colours[0])
	})

	t.Run("should build every level again when the looks change, even above reliefs that are the same", func(t *testing.T) {
		b := newBuilder(t, true)
		storeChunk(t, b, chunkAt(0, 0, "minecraft:stone"))
		b.CheckLooks()
		must.NoError(t, b.build(t.Context()))
		// As if building every relief stopped part way, after the tile's was built but not the one
		// above it
		must.NoError(t, b.folder.Replace("maps/overworld/reliefs/1/0/0.gz", Marshal(Relief{})))

		// A grass colour of its own for plains, which stone doesn't use
		storeLooks(t, b, `{"format": 1, "biomes": {"minecraft:plains": {"water": "#000000", "grass": "#102030"}}}`)
		b.CheckLooks()
		must.NoError(t, b.build(t.Context()))

		must.Eq(t, there|stoneGrey, loadRelief(t, b, Pos{Level: 1}).Colours[0])
	})

	t.Run("should not build every relief again when the looks are the same", func(t *testing.T) {
		b := newBuilder(t, true)
		storeChunk(t, b, chunkAt(0, 0, "minecraft:stone"))
		b.CheckLooks()
		must.NoError(t, b.build(t.Context()))
		must.NoError(t, b.folder.Replace("maps/overworld/reliefs/0/0/0.gz", Marshal(Relief{})))

		b.CheckLooks()
		must.NoError(t, b.build(t.Context()))

		must.Eq(t, 0, loadRelief(t, b, Pos{}).Colours[0])
	})
}

// newBuilder returns a builder with its own storage folder, with testPack's looks if hasLooks
func newBuilder(t *testing.T, hasLooks bool) *Builder {
	t.Helper()

	folder, err := storage.OpenFolder(t.TempDir())
	must.NoError(t, err)
	b := NewBuilder(tile.NewStore(folder), looks.NewStore(folder), NewStore(folder), folder, func(string, []Pos) {})
	if hasLooks {
		_, biomes := testPack(t)
		storeLooks(t, b, string(biomes))
	}
	// Each test asks for what it needs to be built, rather than the check that NewBuilder asks for
	b.mu.Lock()
	b.checkLooks = false
	b.mu.Unlock()
	return b
}

// storeLooks stores testPack's asset pack, with other biomes
func storeLooks(t *testing.T, b *Builder, biomes string) {
	t.Helper()

	pack, _ := testPack(t)
	must.NoError(t, b.looks.ReplaceAssetPack(pack))
	must.NoError(t, b.looks.ReplaceBiomes([]byte(biomes)))
}

// storeChunk stores a chunk in its tile, and returns it
func storeChunk(t *testing.T, b *Builder, c chunk.Chunk) []chunk.Chunk {
	t.Helper()

	chunks := []chunk.Chunk{c}
	_, err := b.tiles.ReplaceChunks(t.Context(), "overworld", chunk.Message{MinY: -64, Chunks: chunks})
	must.NoError(t, err)
	return chunks
}

func loadRelief(t *testing.T, b *Builder, pos Pos) *Relief {
	t.Helper()

	relief, err := b.reliefs.load("overworld", pos)
	must.NoError(t, err)
	return relief
}

// chunkAt returns a chunk with a block of a state in its north-west corner
func chunkAt(x, z int, state string) chunk.Chunk {
	return chunk.Chunk{
		Pos:    chunk.Pos{X: x, Z: z},
		Biomes: plains(),
		Blocks: []chunk.Block{{Y: 63, State: state, Sides: chunk.Up}},
		Light:  []byte{0xF0},
	}
}

func TestStore(t *testing.T) {
	t.Run("should refuse map IDs that aren't safe as a folder's name, and levels that aren't made", func(t *testing.T) {
		folder, err := storage.OpenFolder(t.TempDir())
		must.NoError(t, err)
		store := NewStore(folder)

		_, err = store.Replace("..", Pos{}, Relief{})
		must.ErrorIs(t, err, tile.ErrMapID)
		_, err = store.Read("overworld", Pos{Level: MaxLevel + 1})
		must.ErrorIs(t, err, fs.ErrNotExist)
	})

	t.Run("should only write a relief that's different", func(t *testing.T) {
		folder, err := storage.OpenFolder(t.TempDir())
		must.NoError(t, err)
		store := NewStore(folder)

		first, err := store.Replace("overworld", Pos{}, Relief{})
		must.NoError(t, err)
		again, err := store.Replace("overworld", Pos{}, Relief{})
		must.NoError(t, err)

		must.True(t, first)
		must.False(t, again)
	})

	t.Run("should give when each relief was written, at every level", func(t *testing.T) {
		folder, err := storage.OpenFolder(t.TempDir())
		must.NoError(t, err)
		store := NewStore(folder)
		for _, pos := range []Pos{{X: -1, Z: 2}, {Level: 3, X: 0, Z: -5}} {
			_, err := store.Replace("overworld", pos, Relief{})
			must.NoError(t, err)
		}

		times, err := store.Times("overworld")

		must.NoError(t, err)
		must.SliceContainsAll(t, []Pos{{X: -1, Z: 2}, {Level: 3, X: 0, Z: -5}}, slices.Collect(maps.Keys(times)))
	})
}
