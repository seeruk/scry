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

// The same chunk and bytes as in the connector's own test, ChunkMessageTest, so that the two agree.
var (
	plainsChunk = Chunk{
		Pos:    Pos{X: -1, Z: 70},
		Biomes: allOf("minecraft:plains"),
		Blocks: []Block{
			{X: 1, Y: -64, Z: 0, State: "minecraft:stone", Sides: Up},
			{X: 3, Y: -63, Z: 1, State: "minecraft:stone", Sides: Up},
		},
		Light: []byte{0xF0, 0xE4},
	}
	plainsBytes = slices.Concat(
		// Version 1, and -64
		[]byte{1, 127},
		[]byte{1, 15}, []byte("minecraft:stone"),
		[]byte{1, 16}, []byte("minecraft:plains"),
		// One chunk, at -1 and 70, with the first biome in each column
		[]byte{1, 1, 0x8C, 1}, make([]byte, 256),
		// Two blocks, at 1 and 275, which are both the first state, with their tops visible
		[]byte{2, 1, 0x92, 2, 0, 0, 2, 2},
		[]byte{0xF0, 0xE4},
	)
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
				{X: 0, Y: 71, Z: 0, State: "minecraft:torch", Sides: allSides},
				{X: 1, Y: 71, Z: 0, State: "minecraft:sand", Sides: West},
				{X: 8, Y: 90, Z: 8, State: "minecraft:glass", Sides: Inside},
			},
			// The sand's 2 spaces, the torch's 7, which include the one that the next sand faces, then
			// the glass's own
			Light: []byte{1, 2, 3, 4, 5, 6, 7, 8, 9, 10},
		}
		mixed.Biomes[17] = "minecraft:river"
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

	t.Run("should return ErrVersion for a newer version", func(t *testing.T) {
		newer := slices.Clone(plainsBytes)
		newer[0] = version + 1

		_, err := Unmarshal(zip(t, newer))
		must.ErrorIs(t, err, ErrVersion)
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
			biome    = 41
			position = biome + 257
			state    = position + 3
			sides    = state + 2
		)
		tests := map[string]func(data []byte) []byte{
			"not zipped":         func([]byte) []byte { return nil },
			"biome out of range": func(data []byte) []byte { data[biome] = 1; return data },
			"state out of range": func(data []byte) []byte { data[state] = 1; return data },
			"unknown side":       func(data []byte) []byte { data[sides] = 0x80; return data },
			"world too low": func(data []byte) []byte {
				// -2049
				return slices.Replace(data, 1, 2, 0x81, 0x20)
			},
			"too many chunks": func(data []byte) []byte {
				return slices.Replace(data, biome-4, biome-3, 0x81, 0x08)
			},
			"bytes left over": func(data []byte) []byte { return append(data, 0) },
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
