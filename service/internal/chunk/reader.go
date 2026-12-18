package chunk

import (
	"encoding/binary"
	"fmt"
	"math"
	"strings"
	"unicode/utf8"
)

// reader reads the format. Once something's wrong, it keeps the first error, and everything it reads
// after that is empty.
//
// It doesn't make room for things before reading them, as a damaged message could say it has
// billions.
type reader struct {
	left []byte
	err  error
}

// message reads everything after the version.
func (r *reader) message() Message {
	message := Message{MinY: r.signed()}
	if message.MinY < lowestY || message.MinY > highestY {
		r.fail("no world starts at %d", message.MinY)
	}
	states := r.names()
	biomes := r.names()

	count := r.number()
	if count > maxChunks {
		r.fail("over %d chunks", maxChunks)
	}
	for range count {
		message.Chunks = append(message.Chunks, r.chunk(message.MinY, states, biomes))
		if r.err != nil {
			break
		}
	}
	return message
}

func (r *reader) chunk(minY int, states, biomes []string) Chunk {
	chunk := Chunk{Pos: Pos{X: r.signed(), Z: r.signed()}}
	for i := range chunk.Biomes {
		chunk.Biomes[i] = r.nameIn(biomes)
	}

	position := 0
	highest := (highestY-minY+1)*columns - 1
	for i := range r.number() {
		step := r.number()
		if i > 0 && step == 0 {
			r.fail("two blocks in the same place")
		}
		if step > highest-position {
			r.fail("block is too high")
		}
		position += step
		if r.err != nil {
			return Chunk{}
		}

		chunk.Blocks = append(chunk.Blocks, Block{
			X: position % width,
			Y: position/columns + minY,
			Z: position / width % width,
		})
	}
	for i := range chunk.Blocks {
		chunk.Blocks[i].State = r.nameIn(states)
	}
	r.sides(chunk.Blocks)

	if r.err != nil {
		return Chunk{}
	}
	chunk.Light = r.bytes(spacesFaced(chunk.Blocks))
	r.fluidCorners(chunk.Blocks)
	chunk.Passages = r.passages(minY)
	chunk.Banners = r.banners(chunk.Blocks)
	return chunk
}

// banners reads a chunk's banners, which are nil if it has none
func (r *reader) banners(blocks []Block) []Banner {
	var banners []Banner
	index := 0
	for i := range r.number() {
		step := r.number()
		if i > 0 && step == 0 {
			r.fail("two banners for the same block")
		}
		if step >= len(blocks)-index {
			r.fail("banner for a block that isn't there")
		}
		colour, name := r.text(), r.text()
		if len(colour) == 0 || len(colour) > maxColourName {
			r.fail("banner's colour has no name, or one over %d bytes", maxColourName)
		}
		if strings.TrimSpace(name) == "" || utf8.RuneCountInString(name) > maxBannerName {
			r.fail("banner has no name, or one over %d characters", maxBannerName)
		}
		if r.err != nil {
			return nil
		}
		index += step
		banners = append(banners, Banner{Block: index, Colour: colour, Name: name})
	}
	return banners
}

// passages reads a chunk's passages, which are nil if it has none
func (r *reader) passages(minY int) []byte {
	count := r.number()
	if count > (highestY-minY)/width+1 {
		r.fail("passages for sections above the world")
	}
	if r.err != nil || count == 0 {
		return nil
	}

	passages := r.bytes(count * passageSides)
	for _, joined := range passages {
		if joined > allPassages {
			r.fail("passages to a side that isn't one")
			return nil
		}
	}
	return passages
}

// fluidCorners reads the corners of the blocks' fluids into them
func (r *reader) fluidCorners(blocks []Block) {
	index := 0
	for i := range r.number() {
		step := r.number()
		if i > 0 && step == 0 {
			r.fail("two fluids' corners for the same block")
		}
		if step >= len(blocks)-index {
			r.fail("fluid's corners for a block that isn't there")
		}
		read := r.bytes(len(FluidCorners{}))
		if r.err != nil {
			return
		}
		index += step
		corners := FluidCorners(read)
		blocks[index].FluidCorners = &corners
	}
}

// sides reads each block's sides into it, including which of them show water.
func (r *reader) sides(blocks []Block) {
	for i, sides := range r.bytes(len(blocks)) {
		blocks[i].Sides = Sides(sides & allSides)
		if sides&showsWater != 0 {
			blocks[i].WaterSides = r.waterSides(blocks[i].Sides)
		}
	}
}

func (r *reader) waterSides(visible Sides) Sides {
	read := r.bytes(1)
	if r.err != nil {
		return 0
	}

	water := Sides(read[0])
	if water == 0 || water&^(visible&^Inside) != 0 {
		r.fail("no water, or water on a side that can't be seen")
	}
	return water
}

func (r *reader) names() []string {
	var names []string
	for range r.number() {
		names = append(names, r.text())
		if r.err != nil {
			break
		}
	}
	return names
}

// text reads the number of bytes in some text, then the text, which must be UTF-8.
func (r *reader) text() string {
	text := string(r.bytes(r.number()))
	if !utf8.ValidString(text) {
		r.fail("text isn't UTF-8")
		return ""
	}
	return text
}

// nameIn reads an index, and returns the name it's for.
func (r *reader) nameIn(names []string) string {
	index := r.number()
	if r.err != nil {
		return ""
	}
	if index >= len(names) {
		r.fail("index %d is out of %d names", index, len(names))
		return ""
	}
	return names[index]
}

func (r *reader) number() int {
	if r.err != nil {
		return 0
	}

	number, size := binary.Uvarint(r.left)
	if size <= 0 || number > math.MaxInt32 {
		r.fail("not a number")
		return 0
	}
	r.left = r.left[size:]
	return int(number)
}

func (r *reader) signed() int {
	if r.err != nil {
		return 0
	}

	number, size := binary.Varint(r.left)
	if size <= 0 || number < math.MinInt32 || number > math.MaxInt32 {
		r.fail("not a signed number")
		return 0
	}
	r.left = r.left[size:]
	return int(number)
}

func (r *reader) bytes(count int) []byte {
	if r.err != nil {
		return nil
	}
	if count > len(r.left) {
		r.fail("ends %d bytes early", count-len(r.left))
		return nil
	}

	read := r.left[:count:count]
	r.left = r.left[count:]
	return read
}

func (r *reader) fail(format string, args ...any) {
	if r.err == nil {
		r.err = fmt.Errorf(format, args...)
	}
}
