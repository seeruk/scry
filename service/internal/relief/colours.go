package relief

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"math"
	"strconv"
	"strings"
)

// The tints that depend on the biome
const (
	grass = iota
	foliage
	dryFoliage
	water
	biomeTints
)

var biomeTintNames = map[string]int{"grass": grass, "foliage": foliage, "dry_foliage": dryFoliage, "water": water}

// The most of a texture or colormap that's read, which is far more than any needs. It's only to
// stop a damaged asset pack from unzipping to more than fits in memory.
const maxImageSize = 64 << 20

// unknownBiome stands in for any that the server hasn't sent the looks of. It's the same as plains.
var unknownBiome = biome{Temperature: 0.8, Downfall: 0.4, Water: "#3f76e4"}

// colour is red, green, and blue, from 0 to 1.
type colour [3]float64

// Colours has how each block looks from straight above, worked out from an asset pack and the
// server's biomes, as docs/asset-pack.md describes them.
type Colours struct {
	// states has the index in looks of each block's states, by their properties
	states map[string]map[string]int
	looks  []fromAbove
	water  fromAbove
	lava   fromAbove
	biomes map[string][biomeTints]colour
}

// fromAbove is how something looks from straight above, from the faces of it that face up. They're
// weighted by how much of its square they cover, and how much they can't be seen through.
type fromAbove struct {
	// cover is how much of the block's square can't be seen through, from 0 to 1
	cover float64
	// weight is what the faces' weights add up to, which can be more than 1 where they overlap
	weight float64
	// top is how high the highest of the faces is, in blocks
	top float64
	// own is the sum of the faces that aren't tinted by the biome, and tinted has a sum for each tint
	// that's multiplied by the biome's colour
	own    colour
	tinted [biomeTints]colour
}

// colourIn returns how it looks in a biome.
func (f fromAbove) colourIn(tints [biomeTints]colour) colour {
	sum := f.own
	for tint, part := range f.tinted {
		for i := range sum {
			sum[i] += part[i] * tints[tint][i]
		}
	}
	for i := range sum {
		sum[i] /= f.weight
	}
	return sum
}

// LoadColours works out how blocks look from an asset pack, and the server's biomes. It returns an
// error if either is damaged.
func LoadColours(pack *zip.Reader, biomesJSON []byte) (*Colours, error) {
	var blocks assetPackBlocks
	if err := readJSON(pack, "blocks.json", &blocks); err != nil {
		return nil, err
	}
	textures, err := readTextures(pack, blocks.Textures)
	if err != nil {
		return nil, err
	}

	colours := &Colours{states: blocks.Blocks}
	for i, look := range blocks.Looks {
		above, err := lookFromAbove(blocks, look, textures)
		if err != nil {
			return nil, fmt.Errorf("look %d: %w", i, err)
		}
		colours.looks = append(colours.looks, above)
	}
	if colours.water, err = fluidFromAbove(blocks, "minecraft:water", textures); err != nil {
		return nil, err
	}
	if colours.lava, err = fluidFromAbove(blocks, "minecraft:lava", textures); err != nil {
		return nil, err
	}
	if colours.biomes, err = readBiomes(pack, biomesJSON); err != nil {
		return nil, err
	}
	return colours, nil
}

// look returns how a block state looks from above, e.g. "minecraft:oak_slab[type=bottom]". It
// returns false if the asset pack doesn't have it.
func (c *Colours) look(state string) (fromAbove, bool) {
	block, properties, _ := strings.Cut(strings.TrimSuffix(state, "]"), "[")
	index, ok := c.states[block][properties]
	if !ok || index < 0 || index >= len(c.looks) {
		return fromAbove{}, false
	}
	return c.looks[index], true
}

// tints returns the colour of each tint in a biome.
func (c *Colours) tints(biome string) [biomeTints]colour {
	if tints, ok := c.biomes[biome]; ok {
		return tints
	}
	return c.biomes[""]
}

// The parts of blocks.json that are needed
type assetPackBlocks struct {
	Blocks map[string]map[string]int `json:"blocks"`
	Looks  []assetPackLook           `json:"looks"`
	Models [][]int                   `json:"models"`
	Faces  []struct {
		Texture int          `json:"texture"`
		Corners [][3]float64 `json:"corners"`
		Tint    *int         `json:"tint"`
	} `json:"faces"`
	Fluids map[string]struct {
		Still int    `json:"still"`
		Tint  string `json:"tint"`
	} `json:"fluids"`
	Textures []assetPackTexture `json:"textures"`
}

type assetPackTexture struct {
	Image  string `json:"image"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

type assetPackLook struct {
	Variants []struct {
		Model int `json:"model"`
	} `json:"variants"`
	Tints []string `json:"tints"`
}

// lookFromAbove works out how a look's first variant looks from above. The others are mostly the
// same model turned around.
func lookFromAbove(blocks assetPackBlocks, look assetPackLook, textures []texture) (fromAbove, error) {
	var above fromAbove
	if len(look.Variants) == 0 {
		return above, nil
	}
	model := look.Variants[0].Model
	if model < 0 || model >= len(blocks.Models) {
		return above, fmt.Errorf("no model %d", model)
	}

	for _, index := range blocks.Models[model] {
		if index < 0 || index >= len(blocks.Faces) {
			return above, fmt.Errorf("no face %d", index)
		}
		face := blocks.Faces[index]
		if face.Texture < 0 || face.Texture >= len(textures) || len(face.Corners) != 4 {
			return above, fmt.Errorf("face %d is damaged", index)
		}
		area := areaFromAbove(face.Corners)
		if area <= 0 {
			continue
		}

		texture := textures[face.Texture]
		weight := area * texture.cover
		part := texture.colour
		tint := -1
		if face.Tint != nil {
			if *face.Tint < 0 || *face.Tint >= len(look.Tints) {
				return above, fmt.Errorf("face %d has no tint %d", index, *face.Tint)
			}
			var err error
			if tint, part, err = applyTint(look.Tints[*face.Tint], part); err != nil {
				return above, err
			}
		}
		above.add(part, tint, weight)
		for _, corner := range face.Corners {
			above.top = max(above.top, corner[1])
		}
	}
	return above, nil
}

// fluidFromAbove works out how a fluid's top looks, from its still texture
func fluidFromAbove(blocks assetPackBlocks, fluid string, textures []texture) (fromAbove, error) {
	look, ok := blocks.Fluids[fluid]
	if !ok {
		return fromAbove{}, nil
	}
	if look.Still < 0 || look.Still >= len(textures) {
		return fromAbove{}, fmt.Errorf("%s has no texture %d", fluid, look.Still)
	}

	// The game's fluids are 8 ninths of a block high when there's none above
	above := fromAbove{top: 8.0 / 9}
	part, tint := textures[look.Still].colour, -1
	if look.Tint != "" {
		var err error
		if tint, part, err = applyTint(look.Tint, part); err != nil {
			return fromAbove{}, err
		}
	}
	above.add(part, tint, textures[look.Still].cover)
	return above, nil
}

// add adds a face's colour, which is tinted by the biome if it has one of the biome's tints
func (f *fromAbove) add(part colour, tint int, weight float64) {
	sum := &f.own
	if tint >= 0 {
		sum = &f.tinted[tint]
	}
	for i := range sum {
		sum[i] += part[i] * weight
	}
	f.weight += weight
	f.cover = min(1, f.weight)
}

// applyTint returns which of the biome's tints a tint is, or applies it to a colour if it's a
// colour of its own, e.g. `#4c0000`
func applyTint(tint string, to colour) (int, colour, error) {
	if biomeTint, ok := biomeTintNames[tint]; ok {
		return biomeTint, to, nil
	}
	own, err := parseColour(tint)
	if err != nil {
		return 0, to, err
	}
	for i := range to {
		to[i] *= own[i]
	}
	return -1, to, nil
}

// areaFromAbove returns how much of a block's square a face covers when it's seen from above, or 0
// or less if it faces sideways or down. Its corners go anticlockwise when seen from the front.
func areaFromAbove(corners [][3]float64) float64 {
	// Half the cross product of a quad's diagonals is its area, and its Y is the part facing up
	first := [2]float64{corners[2][0] - corners[0][0], corners[2][2] - corners[0][2]}
	second := [2]float64{corners[3][0] - corners[1][0], corners[3][2] - corners[1][2]}
	return (first[1]*second[0] - first[0]*second[1]) / 2
}

// texture is the average colour of a texture's still frame, from the pixels that can be seen
type texture struct {
	colour colour
	// cover is how much of it can't be seen through, from 0 to 1
	cover float64
}

func readTextures(pack *zip.Reader, listed []assetPackTexture) ([]texture, error) {
	textures := make([]texture, len(listed))
	for i, details := range listed {
		img, err := readImage(pack, details.Image)
		if err != nil {
			return nil, err
		}
		textures[i] = averageOf(img, details.Width, details.Height)
	}
	return textures, nil
}

// averageOf returns the average of the first frame of a texture, which is the one in its top left
func averageOf(img image.Image, width, height int) texture {
	bounds := img.Bounds()
	width, height = min(width, bounds.Dx()), min(height, bounds.Dy())
	var sum colour
	var alpha float64
	for y := range height {
		for x := range width {
			// They're multiplied by their alpha, from 0 to 0xFFFF
			r, g, b, a := img.At(bounds.Min.X+x, bounds.Min.Y+y).RGBA()
			sum[0] += float64(r)
			sum[1] += float64(g)
			sum[2] += float64(b)
			alpha += float64(a)
		}
	}
	if alpha == 0 {
		return texture{}
	}
	for i := range sum {
		sum[i] /= alpha
	}
	return texture{colour: sum, cover: alpha / 0xFFFF / float64(width*height)}
}

// The parts of the biomes that are needed
type biome struct {
	Temperature   float64 `json:"temperature"`
	Downfall      float64 `json:"downfall"`
	Water         string  `json:"water"`
	Grass         string  `json:"grass"`
	Foliage       string  `json:"foliage"`
	DryFoliage    string  `json:"dryFoliage"`
	GrassModifier string  `json:"grassModifier"`
}

// readBiomes returns the colour of each tint in each biome, with the unknown biome's under "". A
// swamp's patches of darker grass are left out.
func readBiomes(pack *zip.Reader, biomesJSON []byte) (map[string][biomeTints]colour, error) {
	var biomes struct {
		Biomes map[string]biome `json:"biomes"`
	}
	if err := json.Unmarshal(biomesJSON, &biomes); err != nil {
		return nil, fmt.Errorf("biomes: %w", err)
	}

	var colormaps [water]image.Image
	for tint, name := range [...]string{"grass", "foliage", "dry_foliage"} {
		img, err := readImage(pack, "colormaps/"+name+".png")
		if err != nil {
			return nil, err
		}
		colormaps[tint] = img
	}

	tints := map[string][biomeTints]colour{}
	for id, b := range biomes.Biomes {
		colours, err := tintsOf(b, colormaps)
		if err != nil {
			return nil, fmt.Errorf("biome %s: %w", id, err)
		}
		tints[id] = colours
	}
	unknown, err := tintsOf(unknownBiome, colormaps)
	if err != nil {
		return nil, err
	}
	tints[""] = unknown
	return tints, nil
}

func tintsOf(b biome, colormaps [water]image.Image) ([biomeTints]colour, error) {
	var tints [biomeTints]colour
	for tint, own := range [...]string{b.Grass, b.Foliage, b.DryFoliage} {
		if own == "" {
			tints[tint] = fromColormap(colormaps[tint], b.Temperature, b.Downfall)
			continue
		}
		var err error
		if tints[tint], err = parseColour(own); err != nil {
			return tints, err
		}
	}

	var err error
	if tints[water], err = parseColour(b.Water); err != nil {
		return tints, err
	}
	switch b.GrassModifier {
	case "dark_forest":
		dark, _ := parseColour("#28340a")
		for i := range tints[grass] {
			tints[grass][i] = (tints[grass][i] + dark[i]) / 2
		}
	case "swamp":
		tints[grass], _ = parseColour("#6a7039")
	}
	return tints, nil
}

// fromColormap returns a colormap's colour for a climate
func fromColormap(colormap image.Image, temperature, downfall float64) colour {
	t := math.Min(1, math.Max(0, temperature))
	d := math.Min(1, math.Max(0, downfall)) * t
	bounds := colormap.Bounds()
	x := bounds.Min.X + int(math.Floor((1-t)*255))*bounds.Dx()/256
	y := bounds.Min.Y + int(math.Floor((1-d)*255))*bounds.Dy()/256
	r, g, b, a := colormap.At(x, y).RGBA()
	if a == 0 {
		return colour{}
	}
	return colour{float64(r) / float64(a), float64(g) / float64(a), float64(b) / float64(a)}
}

// parseColour reads a colour like `#3f76e4`
func parseColour(text string) (colour, error) {
	hex, ok := strings.CutPrefix(text, "#")
	value, err := strconv.ParseUint(hex, 16, 32)
	if !ok || len(hex) != 6 || err != nil {
		return colour{}, fmt.Errorf("%q isn't a colour", text)
	}
	return colour{float64(value>>16&0xFF) / 255, float64(value>>8&0xFF) / 255, float64(value&0xFF) / 255}, nil
}

// readJSON reads a file from an asset pack. A missing file means the asset pack's damaged, so it's
// not returned as fs.ErrNotExist, which would say there's no asset pack.
func readJSON(pack *zip.Reader, name string, into any) error {
	file, err := pack.Open(name)
	if err != nil {
		return errors.New(name + " is missing")
	}
	defer file.Close() //nolint:errcheck // It's only been read

	if err := json.NewDecoder(file).Decode(into); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	return nil
}

// readImage reads an image from an asset pack. As with readJSON, a missing one isn't
// fs.ErrNotExist.
func readImage(pack *zip.Reader, name string) (image.Image, error) {
	file, err := pack.Open(name)
	if err != nil {
		return nil, errors.New(name + " is missing")
	}
	defer file.Close() //nolint:errcheck // It's only been read

	img, err := png.Decode(io.LimitReader(file, maxImageSize))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	if img.Bounds().Empty() {
		return nil, errors.New(name + " is empty")
	}
	return img, nil
}
