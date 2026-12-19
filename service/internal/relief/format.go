package relief

import (
	"bytes"
	"compress/gzip"
	"errors"
	"fmt"
	"io"
)

const version = 1

// The planes that a relief is written in, each with a byte for every pixel
const (
	red = iota
	green
	blue
	presence
	light
	heightLow
	heightHigh
	planes
)

var (
	// ErrVersion is returned for a relief in a version that this doesn't know.
	ErrVersion = errors.New("unsupported version of the relief format")
	// ErrDamaged is returned for a relief that isn't in the right format at all.
	ErrDamaged = errors.New("not a relief")
)

// Marshal returns a relief in its format, compressed with gzip, as it's stored and served.
//
//nolint:gosec // Each byte only keeps part of a number, on purpose
func Marshal(relief Relief) []byte {
	data := make([]byte, 1+planes*len(relief.Colours))
	data[0] = version
	plane := func(i int) []byte { return data[1+i*len(relief.Colours) : 1+(i+1)*len(relief.Colours)] }

	for i, colour := range relief.Colours {
		plane(red)[i] = byte(colour >> 16)
		plane(green)[i] = byte(colour >> 8)
		plane(blue)[i] = byte(colour)
		plane(presence)[i] = byte(colour >> 24)
		plane(light)[i] = relief.Light[i]
	}
	for i := range relief.Heights {
		height := uint16(relief.Heights[i])
		if i%Width > 0 {
			height -= uint16(relief.Heights[i-1])
		}
		plane(heightLow)[i] = byte(height)
		plane(heightHigh)[i] = byte(height >> 8)
	}
	// The heights were done before they were split into bytes
	for i := range heightLow {
		fromWest(plane(i))
	}

	var zipped bytes.Buffer
	// The best compression takes about ten times as long, for files about a tenth smaller
	writer := gzip.NewWriter(&zipped)
	// Neither can fail when writing to memory
	_, _ = writer.Write(data)
	_ = writer.Close()
	return zipped.Bytes()
}

// Unmarshal reads a relief that Marshal wrote. It returns ErrVersion if it's from a newer version,
// and ErrDamaged if it's not a relief.
//
//nolint:gosec // A height's 2 bytes are put back together as they were split
func Unmarshal(zipped []byte) (Relief, error) {
	reader, err := gzip.NewReader(bytes.NewReader(zipped))
	if err != nil {
		return Relief{}, fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	var relief Relief
	data, err := io.ReadAll(io.LimitReader(reader, int64(2+planes*len(relief.Colours))))
	if err != nil {
		return Relief{}, fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	if len(data) > 0 && data[0] != version {
		return Relief{}, fmt.Errorf("%w: %d", ErrVersion, data[0])
	}
	if len(data) != 1+planes*len(relief.Colours) {
		return Relief{}, fmt.Errorf("%w: it's %d bytes", ErrDamaged, len(data))
	}

	plane := func(i int) []byte { return data[1+i*len(relief.Colours) : 1+(i+1)*len(relief.Colours)] }
	for i := range heightLow {
		toWest(plane(i))
	}
	for i := range relief.Colours {
		relief.Colours[i] = uint32(plane(presence)[i])<<24 | uint32(plane(red)[i])<<16 |
			uint32(plane(green)[i])<<8 | uint32(plane(blue)[i])
		relief.Light[i] = plane(light)[i]
	}
	for i := range relief.Heights {
		height := int16(uint16(plane(heightLow)[i]) | uint16(plane(heightHigh)[i])<<8)
		if i%Width > 0 {
			height += relief.Heights[i-1]
		}
		relief.Heights[i] = height
	}
	return relief, nil
}

// fromWest replaces each byte but the first in each row with how much it's gone up from the one to
// its west, which makes it compress better
func fromWest(plane []byte) {
	for i := len(plane) - 1; i >= 0; i-- {
		if i%Width > 0 {
			plane[i] -= plane[i-1]
		}
	}
}

// toWest undoes fromWest
func toWest(plane []byte) {
	for i := range plane {
		if i%Width > 0 {
			plane[i] += plane[i-1]
		}
	}
}
