package chunk

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
)

// Version is the version of the format that messages are read and written in
const Version = 1

const (
	// maxMessageSize is how big a message can be once it's unzipped. A tile's is about 170 KB, so
	// it's only to stop a small message from unzipping to more than fits in memory.
	maxMessageSize = 16 << 20
	// maxChunks is for the same reason. A tile has up to 64.
	maxChunks = 1024
	// maxBannerName is the most characters in a banner's name, and maxColourName the most bytes in
	// a colour's name, which is far more than a dye's name needs
	maxBannerName, maxColourName = 50, 32
)

// ErrVersion is returned for a message in another version of the format.
var ErrVersion = errors.New("unsupported version of the chunk format")

var errTooBig = fmt.Errorf("message has over %d chunks, or %d bytes", maxChunks, maxMessageSize)

// Message is some chunks of one map.
type Message struct {
	// MinY is the lowest Y in the world. No block is below it.
	MinY   int
	Chunks []Chunk
}

// Marshal writes a message in the newest version of the format, compressed with gzip. It returns an
// error if the message is too big to be read back.
func Marshal(message Message) ([]byte, error) {
	var writer writer
	for _, chunk := range message.Chunks {
		writer.chunk(chunk, message.MinY)
	}

	// The names come first, but they're only known once all of the chunks have been written
	header := binary.AppendUvarint(nil, Version)
	header = binary.AppendVarint(header, int64(message.MinY))
	header = appendNames(header, writer.states.names)
	header = appendNames(header, writer.biomes.names)
	header = binary.AppendUvarint(header, uint64(len(message.Chunks)))

	if len(message.Chunks) > maxChunks || len(header)+len(writer.chunks) > maxMessageSize {
		return nil, errTooBig
	}

	var out bytes.Buffer
	compressed := gzip.NewWriter(&out)
	if _, err := compressed.Write(header); err != nil {
		return nil, err
	}
	if _, err := compressed.Write(writer.chunks); err != nil {
		return nil, err
	}
	if err := compressed.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// Unmarshal reads a message in the newest version of the format, compressed with gzip. It returns
// ErrVersion if it's in another version, and other errors if it's damaged.
func Unmarshal(data []byte) (Message, error) {
	unzipped, err := unzip(data)
	if err != nil {
		return Message{}, fmt.Errorf("unzip message: %w", err)
	}

	reader := reader{left: unzipped}
	if read := reader.number(); reader.err == nil && read != Version {
		return Message{}, fmt.Errorf("%w: %d", ErrVersion, read)
	}

	message := reader.message()
	if reader.err == nil && len(reader.left) > 0 {
		reader.fail("%d bytes left over", len(reader.left))
	}
	if reader.err != nil {
		return Message{}, fmt.Errorf("read message: %w", reader.err)
	}
	return message, nil
}

func unzip(data []byte) ([]byte, error) {
	compressed, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}

	unzipped, err := io.ReadAll(io.LimitReader(compressed, maxMessageSize+1))
	if err != nil {
		return nil, err
	}
	if len(unzipped) > maxMessageSize {
		return nil, errTooBig
	}
	return unzipped, nil
}

// writer writes chunks, collecting the names that they refer to by index.
type writer struct {
	chunks []byte
	states nameList
	biomes nameList
}

func (w *writer) chunk(chunk Chunk, minY int) {
	w.signed(chunk.Pos.X)
	w.signed(chunk.Pos.Z)
	for _, biome := range chunk.Biomes {
		w.number(w.biomes.index(biome))
	}

	w.number(len(chunk.Blocks))
	last := 0
	for _, block := range chunk.Blocks {
		position := ((block.Y-minY)*width+block.Z)*width + block.X
		w.number(position - last)
		last = position
	}
	for _, block := range chunk.Blocks {
		w.number(w.states.index(block.State))
	}
	for _, block := range chunk.Blocks {
		sides := block.Sides
		if block.WaterSides != 0 {
			sides |= showsWater
		}
		w.chunks = append(w.chunks, byte(sides))
	}
	for _, block := range chunk.Blocks {
		if block.WaterSides != 0 {
			w.chunks = append(w.chunks, byte(block.WaterSides))
		}
	}
	w.chunks = append(w.chunks, chunk.Light...)
	w.fluidCorners(chunk.Blocks)
	w.number(len(chunk.Passages) / passageSides)
	w.chunks = append(w.chunks, chunk.Passages...)
	w.banners(chunk.Banners)
}

func (w *writer) banners(banners []Banner) {
	w.number(len(banners))
	last := 0
	for _, banner := range banners {
		w.number(banner.Block - last)
		last = banner.Block
		w.text(banner.Colour)
		w.text(banner.Name)
	}
}

func (w *writer) text(text string) {
	w.number(len(text))
	w.chunks = append(w.chunks, text...)
}

func (w *writer) fluidCorners(blocks []Block) {
	count := 0
	for _, block := range blocks {
		if block.FluidCorners != nil {
			count++
		}
	}

	w.number(count)
	last := 0
	for i, block := range blocks {
		if block.FluidCorners != nil {
			w.number(i - last)
			last = i
			w.chunks = append(w.chunks, block.FluidCorners[:]...)
		}
	}
}

func (w *writer) number(number int) {
	w.chunks = binary.AppendUvarint(w.chunks, uint64(number)) //nolint:gosec // It's only used for numbers from 0
}

func (w *writer) signed(number int) {
	w.chunks = binary.AppendVarint(w.chunks, int64(number))
}

func appendNames(out []byte, names []string) []byte {
	out = binary.AppendUvarint(out, uint64(len(names)))
	for _, name := range names {
		out = binary.AppendUvarint(out, uint64(len(name)))
		out = append(out, name...)
	}
	return out
}

// nameList is a list of different names, in the order they were first used.
type nameList struct {
	names   []string
	indexes map[string]int
}

// index returns a name's index, adding the name if it's new.
func (l *nameList) index(name string) int {
	if index, ok := l.indexes[name]; ok {
		return index
	}
	if l.indexes == nil {
		l.indexes = make(map[string]int)
	}

	index := len(l.names)
	l.names = append(l.names, name)
	l.indexes[name] = index
	return index
}
