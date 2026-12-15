package relief

import (
	"slices"
	"testing"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/shoenig/test/must"
)

func TestFromTile(t *testing.T) {
	colours := testColours(t)

	t.Run("should give each pixel the colour of its top block in its biome, and the top's height", func(t *testing.T) {
		relief := reliefOf(colours, chunk.Block{X: 3, Y: 63, Z: 5, State: "minecraft:grass_block[snowy=false]"})

		must.Eq(t, there|grassGreen, relief.Colours[5*Width+3])
		must.Eq(t, 64, relief.Heights[5*Width+3])
	})

	t.Run("should leave pixels without any blocks empty", func(t *testing.T) {
		relief := reliefOf(colours, chunk.Block{X: 3, Y: 63, Z: 5, State: "minecraft:stone"})

		must.Eq(t, 0, relief.Colours[0])
		must.Eq(t, 0, relief.Heights[0])
	})

	t.Run("should leave out blocks that don't cover any of the one under them", func(t *testing.T) {
		relief := reliefOf(colours,
			chunk.Block{Y: 63, State: "minecraft:stone"},
			chunk.Block{Y: 64, State: "minecraft:short_grass"},
		)

		must.Eq(t, there|stoneGrey, relief.Colours[0])
		must.Eq(t, 64, relief.Heights[0])
	})

	t.Run("should give a block's height up to the top of it", func(t *testing.T) {
		relief := reliefOf(colours,
			chunk.Block{Y: 62, State: "minecraft:stone"},
			chunk.Block{Y: 63, State: "minecraft:stone_slab[type=bottom]"},
		)

		// Half way up is rounded up
		must.Eq(t, 64, relief.Heights[0])
	})

	t.Run("should tint what's under water, more for deeper water, and give the water's height", func(t *testing.T) {
		shallow := reliefOf(colours,
			chunk.Block{Y: 62, State: "minecraft:stone"},
			chunk.Block{Y: 63, State: "minecraft:water[level=0]"},
		)
		deep := reliefOf(colours, slices.Concat(
			[]chunk.Block{{Y: 40, State: "minecraft:stone"}},
			waterFrom(41, 63),
		)...)

		must.Eq(t, 64, shallow.Heights[0])
		must.Eq(t, 64, deep.Heights[0])
		must.Greater(t, blueness(there|stoneGrey), blueness(shallow.Colours[0]))
		must.Greater(t, blueness(shallow.Colours[0]), blueness(deep.Colours[0]))
	})

	t.Run("should only tint what's under water while it's in it", func(t *testing.T) {
		// Water falling off an edge, which can be seen from below
		underFalling := func(y int) uint32 {
			return reliefOf(colours,
				chunk.Block{Y: y, State: "minecraft:stone"},
				chunk.Block{Y: 63, State: "minecraft:water[level=8]", Sides: chunk.Up | chunk.Down},
			).Colours[0]
		}
		// Water with a block under it that has no water in it, and doesn't cover what's under that
		underGrass := func(y int) uint32 {
			return reliefOf(colours,
				chunk.Block{Y: y, State: "minecraft:stone"},
				chunk.Block{Y: 62, State: "minecraft:short_grass"},
				chunk.Block{Y: 63, State: "minecraft:water[level=0]", Sides: chunk.Up},
			).Colours[0]
		}

		must.Eq(t, underFalling(61), underFalling(40))
		must.Eq(t, underGrass(61), underGrass(40))
	})

	t.Run("should draw darkness black, and cover what's under it", func(t *testing.T) {
		relief := reliefOf(colours,
			chunk.Block{Y: 40, State: "minecraft:stone"},
			chunk.Block{Y: 41, State: "minecraft:void_air", Sides: chunk.Up},
		)

		must.Eq(t, there, relief.Colours[0])
		must.Eq(t, 42, relief.Heights[0])
	})

	t.Run("should give a fluid the same height however far it's flowed", func(t *testing.T) {
		height := func(state string) int16 {
			return reliefOf(colours, chunk.Block{Y: 62, State: "minecraft:stone"}, chunk.Block{Y: 63, State: state}).Heights[0]
		}

		must.Eq(t, 64, height("minecraft:water[level=0]"))
		must.Eq(t, 64, height("minecraft:lava[level=3]"))
		must.Eq(t, 64, height("minecraft:lava[level=7]"))
		must.Eq(t, 64, height("minecraft:lava[level=9]"))
	})

	t.Run("should give each pixel the light from other blocks on its top block", func(t *testing.T) {
		ground := chunk.Block{Y: 63, State: "minecraft:stone", Sides: chunk.Up}
		c := chunk.Chunk{Biomes: plains(), Blocks: []chunk.Block{ground}, Light: []byte{0xFD}}

		relief := FromTile(tile.Pos{}, chunk.Message{Chunks: []chunk.Chunk{c}}, colours)

		// Only the light from other blocks is kept, and not daylight
		must.Eq(t, 13, relief.Light[0])
	})

	t.Run("should put each chunk in its place in the tile", func(t *testing.T) {
		pos := tile.Pos{X: -1, Z: 2}
		c := chunk.Chunk{
			Pos:    chunk.Pos{X: -3, Z: 17},
			Biomes: plains(),
			Blocks: []chunk.Block{{X: 4, Y: 63, Z: 6, State: "minecraft:stone"}},
		}

		relief := FromTile(pos, chunk.Message{Chunks: []chunk.Chunk{c}}, colours)

		// The chunk's 5 chunks in from the tile's west, and 1 down from its north
		must.Eq(t, there|stoneGrey, relief.Colours[(16+6)*Width+5*16+4])
	})
}

// reliefOf returns the relief of a tile at 0, 0 with the blocks in its first chunk, which must be
// in order from the bottom up
func reliefOf(colours *Colours, blocks ...chunk.Block) Relief {
	c := chunk.Chunk{Biomes: plains(), Blocks: blocks}
	return FromTile(tile.Pos{}, chunk.Message{Chunks: []chunk.Chunk{c}}, colours)
}

func waterFrom(bottom, top int) []chunk.Block {
	var water []chunk.Block
	for y := bottom; y <= top; y++ {
		water = append(water, chunk.Block{Y: y, State: "minecraft:water[level=0]"})
	}
	return water
}

func plains() [256]string {
	return [256]string(slices.Repeat([]string{"minecraft:plains"}, 256))
}

// blueness returns how much bluer a colour is than it is red
func blueness(colour uint32) int {
	return int(colour&0xFF) - int(colour>>16&0xFF)
}
