package chunk

// What's known of each space in a chunk while its passages are found
const (
	visible byte = 1 << iota
	faced
	open
)

const (
	// sectionSpaces is how many spaces a section has, numbered (y * 16 + z) * 16 + x within it
	sectionSpaces = columns * width
	// passageSides is how many sides a section has, with a byte for each in its passages
	passageSides = 6
	// allPassages is a side's byte when open spaces join it to every side
	allPassages = 1<<passageSides - 1
)

// FindPassages returns which sides of each of the chunk's sections open spaces join, as
// docs/chunk-format.md describes, up to the section with its highest block. Its blocks must be in
// order, and minY is the lowest Y in its world.
//
// Spaces are numbered as blocks' positions are in the format, ((y - minY) * 16 + z) * 16 + x, so
// each section's spaces follow on from the last's.
func (c Chunk) FindPassages(minY int) []byte {
	if len(c.Blocks) == 0 {
		return nil
	}

	sections := (c.Blocks[len(c.Blocks)-1].Y-minY)/width + 1
	spaces := make([]byte, sections*sectionSpaces)
	facedSpaces := markBlocks(spaces, c.Blocks, minY)
	openSky(spaces)
	openFromFaced(spaces, facedSpaces)

	passages := make([]byte, sections*passageSides)
	for section := range sections {
		start := section * sectionSpaces
		findSectionPassages(spaces[start:start+sectionSpaces], passages[section*passageSides:])
	}
	return passages
}

// markBlocks marks visible blocks' spaces, and the spaces their visible sides face, and returns the
// faced ones
func markBlocks(spaces []byte, blocks []Block, minY int) []int {
	at := func(b Block) int { return ((b.Y-minY)*width+b.Z)*width + b.X }
	for _, block := range blocks {
		spaces[at(block)] |= visible
	}

	var facedSpaces []int
	for _, block := range blocks {
		space := at(block)
		if block.Sides&Inside != 0 {
			spaces[space] |= faced
			facedSpaces = append(facedSpaces, space)
		}
		for side := range passageSides {
			if block.Sides&(1<<side) == 0 {
				continue
			}
			if next := nextSpace(space, side, len(spaces)); next >= 0 {
				spaces[next] |= faced
				facedSpaces = append(facedSpaces, next)
			}
		}
	}
	return facedSpaces
}

// openSky opens the spaces above each column's highest visible block. Any block there would be the
// highest, and the highest is always visible, so they're the sky.
func openSky(spaces []byte) {
	for column := range columns {
		for space := len(spaces) - columns + column; space >= 0 && spaces[space]&visible == 0; space -= columns {
			spaces[space] |= open
		}
	}
}

// openFromFaced opens every space that isn't a visible block's, and that the faced spaces join
func openFromFaced(spaces []byte, facedSpaces []int) {
	opened := make([]int, 0, len(facedSpaces))
	for _, space := range facedSpaces {
		opened = openIfClosed(spaces, opened, space)
	}
	for len(opened) > 0 {
		space := opened[len(opened)-1]
		opened = opened[:len(opened)-1]
		for side := range passageSides {
			if next := nextSpace(space, side, len(spaces)); next >= 0 {
				opened = openIfClosed(spaces, opened, next)
			}
		}
	}
}

// openIfClosed opens a space if it isn't a visible block's, or open already, and returns opened
// with it added if it was opened
func openIfClosed(spaces []byte, opened []int, space int) []int {
	if spaces[space]&(visible|open) != 0 {
		return opened
	}
	spaces[space] |= open
	return append(opened, space)
}

// findSectionPassages finds which sides of a section each group of open spaces that join touches,
// and joins them in passages. Sections that are all open or all closed are worked out without
// looking for groups.
func findSectionPassages(spaces, passages []byte) {
	var isOpen [sectionSpaces]bool
	opened := 0
	for cell, known := range spaces {
		if spaceIsOpen(known) {
			isOpen[cell] = true
			opened++
		}
	}
	if opened == 0 {
		return
	}
	if opened == sectionSpaces {
		for side := range passageSides {
			passages[side] = allPassages
		}
		return
	}

	stack := make([]int, 0, sectionSpaces)
	for start := range sectionSpaces {
		if !isOpen[start] {
			continue
		}
		isOpen[start] = false
		stack = append(stack[:0], start)
		var touched byte
		for len(stack) > 0 {
			cell := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			for side := range passageSides {
				next := nextSpace(cell, side, sectionSpaces)
				if next < 0 {
					touched |= 1 << side
				} else if isOpen[next] {
					isOpen[next] = false
					stack = append(stack, next)
				}
			}
		}
		for side := range passageSides {
			if touched&(1<<side) != 0 {
				passages[side] |= touched
			}
		}
	}
}

// spaceIsOpen returns whether a space is open, from what's known of it. A visible block's space is
// open if a visible side faces it, and any other is open if it's been opened.
func spaceIsOpen(known byte) bool {
	if known&visible != 0 {
		return known&faced != 0
	}
	return known&open != 0
}

// nextSpace returns the space next to one along a side, in the order of Sides, or -1 if that's
// past the chunk's sides, or below or above the first or last of count spaces
func nextSpace(space, side, count int) int {
	switch side {
	case 0:
		if space < columns {
			return -1
		}
		return space - columns
	case 1:
		if space+columns >= count {
			return -1
		}
		return space + columns
	case 2:
		if space/width%width == 0 {
			return -1
		}
		return space - width
	case 3:
		if space/width%width == width-1 {
			return -1
		}
		return space + width
	case 4:
		if space%width == 0 {
			return -1
		}
		return space - 1
	default:
		if space%width == width-1 {
			return -1
		}
		return space + 1
	}
}
