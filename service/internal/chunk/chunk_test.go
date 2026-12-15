package chunk

import (
	"testing"

	"github.com/shoenig/test/must"
)

func TestChunk_FacedLight(t *testing.T) {
	t.Run("should find the light in the space that each visible side faces", func(t *testing.T) {
		west := Block{X: 0, Y: 64, Z: 0, Sides: Up | North}
		east := Block{X: 1, Y: 64, Z: 0, Sides: Up}
		// The spaces go from the bottom up, then from north to south, then from west to east
		c := Chunk{Blocks: []Block{west, east}, Light: []byte{0x01, 0x02, 0x03}}

		light := c.FacedLight()

		must.Eq(t, 0x01, light.Of(west, North))
		must.Eq(t, 0x02, light.Of(west, Up))
		must.Eq(t, 0x03, light.Of(east, Up))
		must.Eq(t, 0, light.Of(east, North))
	})
}
