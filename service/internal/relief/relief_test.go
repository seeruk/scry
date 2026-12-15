package relief

import (
	"testing"

	"github.com/shoenig/test/must"
)

func TestPos(t *testing.T) {
	t.Run("should be a quarter of the relief above it", func(t *testing.T) {
		for _, pos := range []Pos{{0, 0, 0}, {0, -1, 3}, {2, -4, -5}} {
			above := pos.Above()
			quarters := above.Quarters()
			must.SliceContains(t, quarters[:], pos)
		}
	})

	t.Run("should list its quarters from north-west to south-east", func(t *testing.T) {
		must.Eq(t, [4]Pos{{0, -2, 4}, {0, -1, 4}, {0, -2, 5}, {0, -1, 5}}, Pos{1, -1, 2}.Quarters())
	})
}

func TestShrink(t *testing.T) {
	t.Run("should average the pixels under each one that have anything there", func(t *testing.T) {
		var southEast Relief
		southEast.Colours[0], southEast.Heights[0] = there|0x102030, 60
		southEast.Colours[1], southEast.Heights[1] = there|0x302010, 65
		southEast.Colours[Width], southEast.Heights[Width] = there|0x202020, 70
		southEast.Light[0], southEast.Light[1] = 15, 6

		shrunk := Shrink([4]*Relief{nil, nil, nil, &southEast})

		at := Width/2*Width + Width/2
		must.Eq(t, there|0x202020, shrunk.Colours[at])
		must.Eq(t, 65, shrunk.Heights[at])
		must.Eq(t, 7, shrunk.Light[at])
		must.Eq(t, 0, shrunk.Colours[0])
		must.Eq(t, 0, shrunk.Colours[at+1])
	})
}

func TestMarshal(t *testing.T) {
	t.Run("should be read back as it was", func(t *testing.T) {
		var relief Relief
		for i := range relief.Colours {
			relief.Colours[i] = there | uint32(i*7919)&0xFFFFFF
			relief.Heights[i] = int16(i%300 - 100)
			relief.Light[i] = uint8(i % 16)
		}
		relief.Colours[5], relief.Heights[5] = 0, 0
		relief.Heights[6], relief.Heights[7] = -2048, 4095

		read, err := Unmarshal(Marshal(relief))
		must.NoError(t, err)
		must.Eq(t, relief, read)
	})
}

// exampleBytes is the example in docs/relief-format.md, which the page's own test reads too: a
// relief with only its 2 most north-western pixels, at 0x102030, 64 blocks high, and in light of
// 15, then 0x302010, 62 blocks high, and in light of 3
func exampleBytes() []byte {
	const pixels = Width * Width
	data := make([]byte, 1+planes*pixels)
	data[0] = version
	for i, start := range [planes][3]byte{
		{0x10, 0x20, 0xD0},
		{0x20, 0x00, 0xE0},
		{0x30, 0xE0, 0xF0},
		{0xFF, 0x00, 0x01},
		{0x0F, 0xF4, 0xFD},
		{0x40, 0xFE, 0xC2},
		{0x00, 0xFF, 0xFF},
	} {
		copy(data[1+i*pixels:], start[:])
	}
	return data
}

func TestMarshal_example(t *testing.T) {
	var relief Relief
	relief.Colours[0], relief.Heights[0], relief.Light[0] = there|0x102030, 64, 15
	relief.Colours[1], relief.Heights[1], relief.Light[1] = there|0x302010, 62, 3

	must.Eq(t, exampleBytes(), unzipped(t, Marshal(relief)))
}

func TestUnmarshal(t *testing.T) {
	t.Run("should return ErrVersion for a newer version", func(t *testing.T) {
		data := Marshal(Relief{})
		data = unzipped(t, data)
		data[0] = version + 1

		_, err := Unmarshal(zipped(t, data))
		must.ErrorIs(t, err, ErrVersion)
	})

	t.Run("should return ErrDamaged for what isn't a relief", func(t *testing.T) {
		for _, data := range [][]byte{nil, []byte("not zipped"), zipped(t, []byte{version, 1, 2, 3})} {
			_, err := Unmarshal(data)
			must.ErrorIs(t, err, ErrDamaged)
		}
	})
}
