// Package chunk has what can be seen of the world's chunks, in the format that the connector sends
// them in, and that tiles are stored in. It's described in docs/chunk-format.md.
package chunk

// Pos is where a chunk is in the world, in chunks.
type Pos struct {
	X, Z int
}

// Chunk is everything that's kept about a chunk.
type Chunk struct {
	Pos Pos
	// Biomes has the name of each column's biome, from north to south, then from west to east.
	Biomes [columns]string
	// Blocks has the visible blocks, from the bottom layer up, then in the same order as Biomes.
	Blocks []Block
	// Light has the light in each space that's faced by a visible side, in the same order as Blocks.
	// Daylight is in the higher 4 bits, and light from other blocks in the lower 4.
	Light []byte
}

// Block is a block that's at least partly visible.
type Block struct {
	// X and Z are from 0 to 15, within the chunk. Y is the block's height in the world.
	X, Y, Z int
	// State is the block's ID and properties, e.g. "minecraft:oak_log[axis=y]".
	State string
	Sides Sides
	// WaterSides is which of Sides show water that the block is in, e.g. a waterlogged fence's.
	// Water itself has none, as its Sides already say so.
	WaterSides Sides
	// FluidCorners is how high the corners of its fluid's top are, if it has a fluid that can be
	// seen. It's nil if not, or if the chunk was sent in version 1, which didn't have them.
	FluidCorners *FluidCorners
}

// FluidCorners has the height of each corner of a fluid's top, in 255ths of a block, from the
// north-west, then the north-east, south-west, and south-east.
type FluidCorners [4]byte

// Sides has a bit for each of a block's sides that can be seen, and one for its inside.
type Sides byte

// The bits of Sides, in the format's order.
const (
	Down Sides = 1 << iota
	Up
	North
	South
	West
	East
	// Inside is the parts of a block that aren't against a side, e.g. all of a torch.
	Inside

	allSides = 1<<iota - 1
	// showsWater is the bit that the format sets on blocks with any WaterSides
	showsWater = allSides + 1
)

const (
	width   = 16
	columns = width * width
	// The game doesn't allow worlds to go any further down or up than these
	lowestY, highestY = -2048, 2047
)

// spacesFaced counts the spaces that a chunk's visible sides face, counting any that are faced by
// several sides once. A block's inside faces its own space. The blocks must be in order.
func spacesFaced(blocks []Block) int {
	if len(blocks) == 0 {
		return 0
	}

	// The grid goes one space past the blocks in every direction, as their sides can face those
	const gridWidth = width + 2
	lowest, highest := blocks[0].Y, blocks[len(blocks)-1].Y
	grid := make([]bool, (highest-lowest+3)*gridWidth*gridWidth)

	steps := [...]struct {
		side Sides
		step int
	}{
		{Down, -gridWidth * gridWidth},
		{Up, gridWidth * gridWidth},
		{North, -gridWidth},
		{South, gridWidth},
		{West, -1},
		{East, 1},
		{Inside, 0},
	}

	count := 0
	for _, block := range blocks {
		index := ((block.Y-lowest+1)*gridWidth+block.Z+1)*gridWidth + block.X + 1
		for _, s := range steps {
			if block.Sides&s.side != 0 && !grid[index+s.step] {
				grid[index+s.step] = true
				count++
			}
		}
	}
	return count
}
