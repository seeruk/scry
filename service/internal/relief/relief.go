// Package relief makes reliefs from tiles, and stores them. Their format is described in
// docs/relief-format.md.
package relief

import "github.com/seeruk/scry/service/internal/tile"

const (
	// Width is how many pixels wide and long a relief is. At level 0, it's a tile, with a pixel for
	// each block, and each level above has a pixel for twice as many blocks each way.
	Width = 128
	// MaxLevel is the highest level that reliefs are made at. A relief at this level is over half a
	// million blocks wide.
	MaxLevel = 12
)

// Pos is where a relief is on a map, in reliefs at its level.
type Pos struct {
	Level, X, Z int
}

// PosOfTile returns the position of the relief at level 0 that's made from a tile.
func PosOfTile(pos tile.Pos) Pos {
	return Pos{X: pos.X, Z: pos.Z}
}

// Tile returns the position of the tile that a relief at level 0 is made from.
func (p Pos) Tile() tile.Pos {
	return tile.Pos{X: p.X, Z: p.Z}
}

// Above returns the position of the relief at the next level up that this one's a quarter of.
func (p Pos) Above() Pos {
	return Pos{Level: p.Level + 1, X: floorDiv(p.X, 2), Z: floorDiv(p.Z, 2)}
}

// Quarters returns the positions of the 4 reliefs at the level below that this one's made from, in
// the order north-west, north-east, south-west, and south-east.
func (p Pos) Quarters() [4]Pos {
	x, z, level := p.X*2, p.Z*2, p.Level-1
	return [4]Pos{{level, x, z}, {level, x + 1, z}, {level, x, z + 1}, {level, x + 1, z + 1}}
}

// Relief is a square of a map from straight above, with a colour, a height, and light for each
// pixel. The pixels go from north to south, then from west to east.
type Relief struct {
	// Colours has each pixel's colour as 0xRRGGBB, with the highest byte set to 0xFF if there's
	// anything there, or 0 if there isn't.
	Colours [Width * Width]uint32
	// Heights has how high the top of each pixel is, in blocks. A pixel for several blocks has their
	// average.
	Heights [Width * Width]int16
	// Light has the light from other blocks on each pixel, from 0 to 15. A pixel for several blocks
	// has their average.
	Light [Width * Width]uint8
}

// Shrink returns a relief made from 4 at the level below, in the order that Pos.Quarters gives
// them. Each pixel is the average of the 4 under it that have anything there. A relief that
// isn't there is nil.
func Shrink(quarters [4]*Relief) Relief {
	var shrunk Relief
	const half = Width / 2
	for i, quarter := range quarters {
		if quarter == nil {
			continue
		}
		left, top := i%2*half, i/2*half
		for z := range half {
			for x := range half {
				at := (top+z)*Width + left + x
				shrunk.Colours[at], shrunk.Heights[at], shrunk.Light[at] = average(quarter, x*2, z*2)
			}
		}
	}
	return shrunk
}

// average returns the average colour, height, and light of the 2 by 2 pixels from a corner.
//
//nolint:gosec // The averages are no bigger than what they're of
func average(relief *Relief, x, z int) (uint32, int16, uint8) {
	var red, green, blue, height, light, count int
	for _, at := range [...]int{z*Width + x, z*Width + x + 1, (z+1)*Width + x, (z+1)*Width + x + 1} {
		colour := relief.Colours[at]
		if colour == 0 {
			continue
		}
		red += int(colour >> 16 & 0xFF)
		green += int(colour >> 8 & 0xFF)
		blue += int(colour & 0xFF)
		height += int(relief.Heights[at])
		light += int(relief.Light[at])
		count++
	}
	if count == 0 {
		return 0, 0, 0
	}
	rounded := func(sum int) uint32 { return uint32((sum + count/2) / count) }
	colour := there | rounded(red)<<16 | rounded(green)<<8 | rounded(blue)
	return colour, int16(floorDiv(height*2+count, count*2)), uint8(rounded(light))
}

// there is the bit of a colour that says there's anything there
const there = 0xFF000000

func floorDiv(number, by int) int {
	divided := number / by
	if number%by < 0 {
		divided--
	}
	return divided
}
