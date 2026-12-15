package relief

import (
	"io/fs"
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
	b := NewBuilder(tile.NewStore(folder), looks.NewStore(folder), NewStore(folder), folder)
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
	must.NoError(t, b.tiles.ReplaceChunks(t.Context(), "overworld", chunk.Message{MinY: -64, Chunks: chunks}))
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

		must.ErrorIs(t, store.Replace("..", Pos{}, Relief{}), tile.ErrMapID)
		_, err = store.Read("overworld", Pos{Level: MaxLevel + 1})
		must.ErrorIs(t, err, fs.ErrNotExist)
	})
}
