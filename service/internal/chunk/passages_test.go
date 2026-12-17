package chunk

import (
	"testing"

	"github.com/shoenig/test/must"
)

// Chunks here have a `minY` of 0, so sections start at 0, 16, 32, and so on.

func TestChunk_FindPassages(t *testing.T) {
	sides := []Sides{Down, Up, North, South, West, East}
	// joinedTo returns the sides that a section's passages join to each side
	joinedTo := func(passages []byte, section int) map[Sides]Sides {
		joined := make(map[Sides]Sides)
		for i, side := range sides {
			joined[side] = Sides(passages[section*passageSides+i])
		}
		return joined
	}
	around := North | South | West | East
	all := Down | Up | around

	t.Run("should find the passages of the format's example", func(t *testing.T) {
		must.Eq(t, plainsPassages, plainsChunk.FindPassages(-64))
	})

	t.Run("should find none for a chunk with no blocks", func(t *testing.T) {
		must.Nil(t, Chunk{}.FindPassages(0))
	})

	t.Run("should only find them up to the section with the highest block", func(t *testing.T) {
		c := Chunk{Blocks: []Block{{X: 0, Y: 20, Z: 0, Sides: Up}}}
		must.SliceLen(t, 2*passageSides, c.FindPassages(0))
	})

	t.Run("should keep the space above a floor seen from above and below apart from the space below", func(t *testing.T) {
		passages := Chunk{Blocks: layerAt(8, Up|Down)}.FindPassages(0)
		must.Eq(t, map[Sides]Sides{
			Down: Down | around, Up: Up | around,
			North: all, South: all, West: all, East: all,
		}, joinedTo(passages, 0))
	})

	t.Run("should close the rock under a floor, as no visible side faces it", func(t *testing.T) {
		passages := Chunk{Blocks: layerAt(8, Up)}.FindPassages(0)
		must.Eq(t, map[Sides]Sides{
			Down: 0, Up: Up | around,
			North: Up | around, South: Up | around, West: Up | around, East: Up | around,
		}, joinedTo(passages, 0))
	})

	t.Run("should open nothing with a side that faces out of the chunk", func(t *testing.T) {
		// The section is rock under a floor at its top, and a block in it shows its east side, as
		// if there were a space in the next chunk
		blocks := append([]Block{{X: 15, Y: 4, Z: 0, Sides: East}}, layerAt(15, Up)...)
		passages := Chunk{Blocks: blocks}.FindPassages(0)
		must.Eq(t, make([]byte, passageSides), passages[:passageSides])
	})
}

// layerAt returns a block for every column of a chunk at a height, with the sides given
func layerAt(y int, sides Sides) []Block {
	blocks := make([]Block, 0, columns)
	for column := range columns {
		blocks = append(blocks, Block{X: column % width, Y: y, Z: column / width, Sides: sides})
	}
	return blocks
}
