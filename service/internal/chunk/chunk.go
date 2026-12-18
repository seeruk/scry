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
	// Passages has which sides of each of its sections open spaces join, from the bottom up, as
	// FindPassages returns them. It's nil if they haven't been worked out.
	Passages []byte
	// Banners has the named banners whose blocks are visible, in the same order as Blocks.
	Banners []Banner
}

// Banner is a named banner that can be seen.
type Banner struct {
	// Block is the index of the banner's block in the chunk's Blocks.
	Block int
	// Colour is the name of the banner's base colour, e.g. "light_blue".
	Colour string
	// Name is the banner's name, as plain text.
	Name string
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
	// FluidCorners is how high the corners of its fluid's top are, which is nil unless it has a fluid
	// that can be seen.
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

// gridWidth is how wide a grid of the spaces around a chunk's blocks is, as it goes one space past
// them in every direction
const gridWidth = width + 2

// steps is how far the space that each side faces is from the block's own, in a grid
var steps = [...]struct {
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

// spacesFaced counts the spaces that a chunk's visible sides face, counting any that are faced by
// several sides once. A block's inside faces its own space. The blocks must be in order.
func spacesFaced(blocks []Block) int {
	grid, _ := gridOfFaced(blocks)
	count := 0
	for _, faced := range grid {
		if faced {
			count++
		}
	}
	return count
}

// gridOfFaced returns a grid of the spaces around the blocks, from the layer under the lowest,
// which is true for each that's faced by a visible side. It also returns where a block is in it.
func gridOfFaced(blocks []Block) ([]bool, func(Block) int) {
	if len(blocks) == 0 {
		return nil, nil
	}

	lowest, highest := blocks[0].Y, blocks[len(blocks)-1].Y
	at := func(b Block) int { return ((b.Y-lowest+1)*gridWidth+b.Z+1)*gridWidth + b.X + 1 }
	grid := make([]bool, (highest-lowest+3)*gridWidth*gridWidth)
	for _, block := range blocks {
		for _, s := range steps {
			if block.Sides&s.side != 0 {
				grid[at(block)+s.step] = true
			}
		}
	}
	return grid, at
}

// FacedLight has the light in the spaces that a chunk's visible sides face.
type FacedLight struct {
	light []byte
	at    func(Block) int
}

// FacedLight returns the light in the spaces that the chunk's visible sides face.
func (c Chunk) FacedLight() FacedLight {
	grid, at := gridOfFaced(c.Blocks)
	light := make([]byte, len(grid))
	next := 0
	for i, faced := range grid {
		if faced && next < len(c.Light) {
			light[i] = c.Light[next]
			next++
		}
	}
	return FacedLight{light: light, at: at}
}

// Of returns the light in the space that one of a block's sides faces, or 0 if it isn't visible.
// The block must be one of the chunk's.
func (f FacedLight) Of(block Block, side Sides) byte {
	if block.Sides&side == 0 {
		return 0
	}
	for _, s := range steps {
		if s.side == side {
			return f.light[f.at(block)+s.step]
		}
	}
	return 0
}
