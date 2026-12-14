// Package tile splits maps into tiles, and stores them.
package tile

import "github.com/seeruk/scry/service/internal/chunk"

const (
	chunksWide = 8
	// The game's region files are 32 chunks wide
	regionTilesWide = 32 / chunksWide
)

// Pos is where a tile is on a map, in tiles.
type Pos struct {
	X, Z int
}

// PosOf returns the position of the tile that a chunk is in.
func PosOf(pos chunk.Pos) Pos {
	return Pos{X: floorDiv(pos.X, chunksWide), Z: floorDiv(pos.Z, chunksWide)}
}

func floorDiv(number, by int) int {
	divided := number / by
	if number%by < 0 {
		divided--
	}
	return divided
}
