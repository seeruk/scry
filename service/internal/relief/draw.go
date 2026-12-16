package relief

import (
	"math"
	"slices"
	"strings"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/tile"
)

const (
	chunkWidth = 16
	// What's under water fades to this, as it does on the page, and halfway there in about 8 blocks
	deepWaterRed, deepWaterGreen, deepWaterBlue = 0.08, 0.22, 0.45
	deepWaterFade                               = 11
	// Once this little of a pixel can be seen through, what's under it is left out
	seenThrough = 0.01
	// A pixel's height is the top of the first thing in it that covers at least this much
	coversTop = 0.5
	// darkness is the state that connectors send behind what can be seen into but not through, e.g.
	// tinted glass
	darkness = "minecraft:void_air"
)

// darkLook is how darkness looks from above: a black block, which nothing can be seen through
var darkLook = fromAbove{cover: 1, weight: 1, top: 1}

// FromTile returns the relief at level 0 for a tile. Each pixel has the colour of what can be seen
// from straight above, in its biome, the height of the top of it, and the light from other blocks
// on it. Daylight is left out.
func FromTile(pos tile.Pos, message chunk.Message, colours *Colours) Relief {
	columns := make([]column, Width*Width)
	for _, c := range message.Chunks {
		left := (c.Pos.X - pos.X*Width/chunkWidth) * chunkWidth
		top := (c.Pos.Z - pos.Z*Width/chunkWidth) * chunkWidth
		if left < 0 || left >= Width || top < 0 || top >= Width {
			continue
		}
		faced := c.FacedLight()
		// The blocks go from the bottom up, so going backwards finds each column's highest first
		for _, block := range slices.Backward(c.Blocks) {
			col := &columns[(top+block.Z)*Width+left+block.X]
			if !col.seen {
				col.light = lightOnTop(faced, block)
			}
			col.addBlock(block, colours, colours.tints(c.Biomes[block.Z*chunkWidth+block.X]))
		}
	}

	var relief Relief
	for i, col := range columns {
		relief.Colours[i], relief.Heights[i] = col.pixel()
		if relief.Colours[i] != 0 {
			relief.Light[i] = col.light
		}
	}
	return relief
}

// lightOnTop returns the light from other blocks on top of a block, or in it if its top can't be
// seen, e.g. a torch's
func lightOnTop(faced chunk.FacedLight, block chunk.Block) byte {
	const fromBlocks = 0x0F
	if block.Sides&chunk.Up != 0 {
		return faced.Of(block, chunk.Up) & fromBlocks
	}
	return faced.Of(block, chunk.Inside) & fromBlocks
}

// column is what's been seen so far going down a column of blocks
type column struct {
	// sum is the colours seen so far, each weighted by how much of it can be seen
	sum colour
	// through is how much can still be seen through to what's under it, from 1 down to 0
	through float64
	height  float64
	// hasHeight is true once something has covered enough to give the height
	hasHeight bool
	// surface is the top of the water that the column's in, which is where what's under it is faded
	// from
	surface float64
	inWater bool
	// lowest is the bottom of the last block that was seen, which is the height if nothing covered
	// enough to give one
	lowest float64
	seen   bool
	// light is the light from other blocks on the highest block
	light byte
}

// addBlock adds the next block down in the column
func (c *column) addBlock(block chunk.Block, colours *Colours, tints [biomeTints]colour) {
	if !c.seen {
		c.through, c.seen = 1, true
	}
	if c.through < seenThrough {
		return
	}
	y := float64(block.Y)
	c.lowest = y

	look, known := colours.look(block.State)
	// Fluids' tops are as high wherever they've flowed, so lakes are level, as they nearly are in
	// the game
	if hasWater(block) && !c.inWater {
		c.inWater = true
		c.surface = y + colours.water.top
		c.addLayer(colours.water, tints, y)
	}
	if id, _, _ := strings.Cut(block.State, "["); id == "minecraft:lava" {
		look, known = colours.lava, true
	}
	if block.State == darkness {
		look, known = darkLook, true
	}
	if known && look.cover > 0 {
		c.addLayer(look, tints, y)
	}
	// Water stops at its bottom, if it can be seen, or at the first block with no water in it, which
	// is the last that's under it
	if !hasWater(block) || waterSides(block)&chunk.Down != 0 {
		c.inWater = false
	}
}

// addLayer adds what's seen of something in a block at y, under what's already been seen
func (c *column) addLayer(look fromAbove, tints [biomeTints]colour, y float64) {
	seen := look.colourIn(tints)
	top := y + look.top
	if c.inWater && top < c.surface {
		fade := 1 - math.Exp(-(c.surface-top)/deepWaterFade)
		for i, deep := range (colour{deepWaterRed, deepWaterGreen, deepWaterBlue}) {
			seen[i] += (deep - seen[i]) * fade
		}
	}

	for i := range c.sum {
		c.sum[i] += seen[i] * look.cover * c.through
	}
	c.through *= 1 - look.cover
	if !c.hasHeight && look.cover >= coversTop {
		c.height, c.hasHeight = top, true
	}
}

// pixel returns the colour and height of what's been seen
func (c *column) pixel() (uint32, int16) {
	if !c.seen || c.through == 1 {
		return 0, 0
	}
	height := c.lowest
	if c.hasHeight {
		height = c.height
	}

	seen := 1 - c.through
	channel := func(value float64) uint32 { return uint32(math.Round(min(1, max(0, value/seen)) * 255)) }
	return there | channel(c.sum[0])<<16 | channel(c.sum[1])<<8 | channel(c.sum[2]), int16(math.Round(height))
}

// waterInBlocks are the blocks that always have water in them, without a property that says so
var waterInBlocks = map[string]bool{
	"minecraft:kelp": true, "minecraft:kelp_plant": true, "minecraft:seagrass": true,
	"minecraft:tall_seagrass": true, "minecraft:bubble_column": true,
}

// waterSides returns which of a block's visible sides show water
func waterSides(block chunk.Block) chunk.Sides {
	if id, _, _ := strings.Cut(block.State, "["); id == "minecraft:water" {
		return block.Sides
	}
	return block.WaterSides
}

func hasWater(block chunk.Block) bool {
	id, properties, _ := strings.Cut(block.State, "[")
	return id == "minecraft:water" || block.WaterSides != 0 || waterInBlocks[id] ||
		strings.Contains(properties, "waterlogged=true")
}
