package chunk

import (
	"bytes"
	"compress/gzip"
	"errors"
	"io"
	"slices"
	"strings"
	"testing"

	"github.com/shoenig/test/must"
)

// The same chunk and bytes as in the connector's and the page's own tests, ChunkMessageTest and
// message.test.ts, so that they all agree.
var (
	plainsChunk = Chunk{
		Pos:    Pos{X: -1, Z: 70},
		Biomes: allOf("minecraft:plains"),
		Blocks: []Block{
			{X: 1, Y: -64, Z: 0, State: "minecraft:stone", Sides: Up},
			{X: 3, Y: -63, Z: 1, State: "minecraft:red_banner[rotation=0]", Sides: Up},
			{
				X: 3, Y: -62, Z: 1, State: "minecraft:seagrass", Sides: Up | Inside, WaterSides: Up,
				FluidCorners: &FluidCorners{227, 200, 227, 255},
			},
		},
		Light:   []byte{0xF0, 0xE4, 0xF0},
		Banners: []Banner{{Block: 1, Colour: "red", Name: "Home"}},
	}
	plainsBytes = slices.Concat(
		// Version 4, and -64
		[]byte{4, 127},
		[]byte{3, 15}, []byte("minecraft:stone"), []byte{32}, []byte("minecraft:red_banner[rotation=0]"),
		[]byte{18}, []byte("minecraft:seagrass"),
		[]byte{1, 16}, []byte("minecraft:plains"),
		// One chunk, at -1 and 70, with the first biome in each column
		[]byte{1, 1, 0x8C, 1}, make([]byte, 256),
		// Three blocks, at 1, 275, and 531, which are each of the states in turn, with their tops
		// visible. The last one's inside is too, and its top shows water.
		[]byte{3, 1, 0x92, 2, 0x80, 2, 0, 1, 2, 2, 2, 0xC2, 2},
		[]byte{0xF0, 0xE4, 0xF0},
		// The last block's water has its corners at 227, 200, 227, and 255
		[]byte{1, 2, 0xE3, 0xC8, 0xE3, 0xFF},
		// No passages
		[]byte{0},
		// One banner, which is the second block, with its colour and name
		[]byte{1, 1, 3}, []byte("red"), []byte{4}, []byte("Home"),
	)

	// plainsPassages are the passages that plainsChunk has on a cave map. It's all open but for the
	// two blocks of stone, which no visible side faces, so its one section is open from every side
	// to every other.
	plainsPassages = []byte{0x3F, 0x3F, 0x3F, 0x3F, 0x3F, 0x3F}
	// plainsCaveBytes is plainsBytes with plainsPassages
	plainsCaveBytes = slices.Concat(
		plainsBytes[:len(plainsBytes)-plainsBannersSize-1], []byte{1}, plainsPassages,
		plainsBytes[len(plainsBytes)-plainsBannersSize:],
	)
	// plainsBannersSize is how many bytes plainsChunk's banners take, at the end of plainsBytes
	plainsBannersSize = 11
)

func TestMarshal(t *testing.T) {
	t.Run("should write what the connector does", func(t *testing.T) {
		data, err := Marshal(Message{MinY: -64, Chunks: []Chunk{plainsChunk}})
		must.NoError(t, err)

		reader, err := gzip.NewReader(bytes.NewReader(data))
		must.NoError(t, err)
		unzipped, err := io.ReadAll(reader)
		must.NoError(t, err)
		must.Eq(t, plainsBytes, unzipped)
	})

	t.Run("should write chunks that can be read back", func(t *testing.T) {
		mixed := Chunk{
			Pos:    Pos{X: 3, Z: -4},
			Biomes: allOf("minecraft:desert"),
			Blocks: []Block{
				{X: 15, Y: 70, Z: 15, State: "minecraft:sand", Sides: Up | East},
				{X: 0, Y: 71, Z: 0, State: "minecraft:lava", Sides: allSides, FluidCorners: &FluidCorners{1, 2, 3, 4}},
				{X: 1, Y: 71, Z: 0, State: "minecraft:sand", Sides: West},
				{
					X: 8, Y: 90, Z: 8, State: "minecraft:water", Sides: Inside,
					FluidCorners: &FluidCorners{5, 6, 7, 8},
				},
			},
			// The sand's 2 spaces, the lava's 7, which include the one that the next sand faces, then
			// the water's own
			Light: []byte{1, 2, 3, 4, 5, 6, 7, 8, 9, 10},
		}
		mixed.Biomes[17] = "minecraft:river"
		mixed.Passages = mixed.FindPassages(-64)
		empty := Chunk{Pos: Pos{X: 4, Z: -4}, Biomes: allOf("minecraft:the_void"), Light: []byte{}}
		message := Message{MinY: -64, Chunks: []Chunk{plainsChunk, mixed, empty}}

		data, err := Marshal(message)
		must.NoError(t, err)
		read, err := Unmarshal(data)
		must.NoError(t, err)
		must.Eq(t, message, read)
	})

	t.Run("should return an error for a message that's too big to read back", func(t *testing.T) {
		_, err := Marshal(Message{Chunks: make([]Chunk, maxChunks+1)})
		must.ErrorIs(t, err, errTooBig)

		long := Chunk{Biomes: allOf(strings.Repeat("a", maxMessageSize))}
		_, err = Marshal(Message{Chunks: []Chunk{long}})
		must.ErrorIs(t, err, errTooBig)
	})
}

func TestUnmarshal(t *testing.T) {
	t.Run("should read what the connector writes", func(t *testing.T) {
		message, err := Unmarshal(zip(t, plainsBytes))
		must.NoError(t, err)
		must.Eq(t, Message{MinY: -64, Chunks: []Chunk{plainsChunk}}, message)
	})

	t.Run("should read a chunk's passages", func(t *testing.T) {
		message, err := Unmarshal(zip(t, plainsCaveBytes))
		must.NoError(t, err)
		must.Eq(t, plainsPassages, message.Chunks[0].Passages)
	})

	t.Run("should return ErrVersion for an older or newer version", func(t *testing.T) {
		for _, other := range []byte{version - 1, version + 1} {
			data := slices.Clone(plainsBytes)
			data[0] = other

			_, err := Unmarshal(zip(t, data))
			must.ErrorIs(t, err, ErrVersion, must.Sprint(other))
		}
	})

	t.Run("should return an error wherever a message is cut off", func(t *testing.T) {
		for length := range plainsBytes {
			_, err := Unmarshal(zip(t, plainsBytes[:length]))
			must.Error(t, err, must.Sprintf("cut off after %d bytes", length))
		}
	})

	t.Run("should return an error for a damaged message", func(t *testing.T) {
		// Where the first biome, and the first block's parts, are in plainsBytes
		const (
			biome    = 93
			position = biome + 257
			state    = position + 5
			water    = state + 6
		)
		// Where the fluids' corners start, then the passages, the banners, and the banner's name
		banners := len(plainsBytes) - plainsBannersSize
		passages := banners - 1
		corners := passages - 6
		name := len(plainsBytes) - 5
		tests := map[string]func(data []byte) []byte{
			"not zipped":         func([]byte) []byte { return nil },
			"biome out of range": func(data []byte) []byte { data[biome] = 1; return data },
			"state out of range": func(data []byte) []byte { data[state] = 3; return data },
			"no water":           func(data []byte) []byte { data[water] = 0; return data },
			"water on a hidden side": func(data []byte) []byte {
				data[water] = byte(Up | Down)
				return data
			},
			"water on an inside": func(data []byte) []byte { data[water] = byte(Inside); return data },
			"world too low": func(data []byte) []byte {
				// -2049
				return slices.Replace(data, 1, 2, 0x81, 0x20)
			},
			"too many chunks": func(data []byte) []byte {
				return slices.Replace(data, biome-4, biome-3, 0x81, 0x08)
			},
			"bytes left over": func(data []byte) []byte { return append(data, 0) },
			"fluid's corners for a block that isn't there": func(data []byte) []byte {
				data[corners+1] = 3
				return data
			},
			"two fluids' corners for one block": func(data []byte) []byte {
				data[corners] = 2
				return slices.Insert(data, corners+6, 0, 1, 1, 1, 1)
			},
			"passages above the world": func(data []byte) []byte {
				// 257 sections, which go far higher than any world can
				return slices.Replace(data, passages, passages+1, 0x81, 0x02)
			},
			"passages to a side that isn't one": func(data []byte) []byte {
				return slices.Replace(data, passages, passages+1, 1, 0x40, 0, 0, 0, 0, 0)
			},
			"banner for a block that isn't there": func(data []byte) []byte {
				data[banners+1] = 3
				return data
			},
			"two banners for one block": func(data []byte) []byte {
				data[banners] = 2
				return slices.Concat(data, []byte{0, 3}, []byte("red"), []byte{4}, []byte("Away"))
			},
			"banner with no name": func(data []byte) []byte {
				return slices.Replace(data, name, len(data), 0)
			},
			"banner with only spaces in its name": func(data []byte) []byte {
				return slices.Replace(data, name+1, len(data), ' ', ' ', ' ', ' ')
			},
			"banner's name too long": func(data []byte) []byte {
				return slices.Concat(data[:name], []byte{51}, bytes.Repeat([]byte("a"), 51))
			},
			"banner's colour with no name": func(data []byte) []byte {
				return slices.Replace(data, banners+2, banners+6, 0)
			},
			"text that isn't UTF-8": func(data []byte) []byte {
				data[name+1] = 0xFF
				return data
			},
			"blocks at the same place": func(data []byte) []byte {
				return slices.Replace(data, position+1, position+3, 0)
			},
			"block too high": func(data []byte) []byte {
				return slices.Replace(data, position+1, position+3, 0xFF, 0xFF, 0x7F)
			},
		}

		for name, damage := range tests {
			t.Run(name, func(t *testing.T) {
				data := damage(slices.Clone(plainsBytes))
				if data != nil {
					data = zip(t, data)
				}
				_, err := Unmarshal(data)
				must.Error(t, err)
				must.False(t, errors.Is(err, ErrVersion))
			})
		}
	})

	t.Run("should return an error for more than fits in memory", func(t *testing.T) {
		_, err := Unmarshal(zip(t, make([]byte, maxMessageSize+1)))
		must.ErrorIs(t, err, errTooBig)
	})
}

func FuzzUnmarshal(f *testing.F) {
	f.Add(plainsBytes)
	f.Add(plainsCaveBytes)
	f.Fuzz(func(t *testing.T, data []byte) {
		message, err := Unmarshal(zip(t, data))
		if err != nil {
			return
		}

		written, err := Marshal(message)
		must.NoError(t, err)
		read, err := Unmarshal(written)
		must.NoError(t, err)
		must.Eq(t, message, read)
	})
}

func allOf(biome string) [columns]string {
	return [columns]string(slices.Repeat([]string{biome}, columns))
}

func zip(t *testing.T, data []byte) []byte {
	t.Helper()

	var out bytes.Buffer
	writer := gzip.NewWriter(&out)
	_, err := writer.Write(data)
	must.NoError(t, err)
	must.NoError(t, writer.Close())
	return out.Bytes()
}
