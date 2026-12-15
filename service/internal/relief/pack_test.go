package relief

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"testing"

	"github.com/shoenig/test/must"
)

// The colours that testPack's textures and colormaps have
const (
	stoneGrey  = 0x808080
	grassGreen = 0x80FF40
	plainsBlue = 0x3F76E4
)

// up and cross are the corners of a block's top, and of one half of a plant's cross
var (
	up    = [][3]float64{{0, 1, 0}, {0, 1, 1}, {1, 1, 1}, {1, 1, 0}}
	cross = [][3]float64{{0, 1, 0}, {0, 0, 0}, {1, 0, 1}, {1, 1, 1}}
	half  = [][3]float64{{0, 0.5, 0}, {0, 0.5, 1}, {1, 0.5, 1}, {1, 0.5, 0}}
)

// testPack returns an asset pack with a few blocks, made by hand, and the biomes to go with it.
func testPack(t *testing.T) ([]byte, []byte) {
	t.Helper()

	tint := 0
	blocks := map[string]any{
		"blocks": map[string]map[string]int{
			"minecraft:stone":       {"": 0},
			"minecraft:grass_block": {"snowy=false": 1},
			"minecraft:short_grass": {"": 2},
			"minecraft:stone_slab":  {"type=bottom": 3},
			"minecraft:water":       {"level=0": 4},
		},
		"looks": []map[string]any{
			{"variants": []map[string]int{{"model": 0, "weight": 1}}},
			{"variants": []map[string]int{{"model": 1, "weight": 1}}, "tints": []string{"grass"}},
			{"variants": []map[string]int{{"model": 2, "weight": 1}}, "tints": []string{"grass"}},
			{"variants": []map[string]int{{"model": 3, "weight": 1}}},
			{"variants": []map[string]int{{"model": 4, "weight": 1}}},
		},
		"models": [][]int{{0}, {1}, {2}, {3}, {}},
		"faces": []map[string]any{
			{"texture": 0, "corners": up},
			{"texture": 1, "corners": up, "tint": &tint},
			{"texture": 1, "corners": cross, "tint": &tint},
			{"texture": 0, "corners": half},
		},
		"fluids": map[string]any{
			"minecraft:water": map[string]any{"still": 2, "tint": "water"},
			"minecraft:lava":  map[string]any{"still": 0},
		},
		"textures": []map[string]any{
			{"image": "textures/0.png", "width": 2, "height": 2},
			{"image": "textures/1.png", "width": 2, "height": 2},
			{"image": "textures/2.png", "width": 2, "height": 2},
		},
	}

	var out bytes.Buffer
	pack := zip.NewWriter(&out)
	addFile(t, pack, "pack.json", []byte(`{"format": 1}`))
	addFile(t, pack, "blocks.json", asJSON(t, blocks))
	addFile(t, pack, "textures/0.png", solidPNG(t, 2, color.NRGBA{R: 0x80, G: 0x80, B: 0x80, A: 0xFF}))
	addFile(t, pack, "textures/1.png", solidPNG(t, 2, color.NRGBA{R: 0xFF, G: 0xFF, B: 0xFF, A: 0xFF}))
	// Water's mostly see-through
	addFile(t, pack, "textures/2.png", solidPNG(t, 2, color.NRGBA{R: 0xFF, G: 0xFF, B: 0xFF, A: 0x80}))
	for _, name := range []string{"grass", "foliage", "dry_foliage"} {
		addFile(t, pack, "colormaps/"+name+".png", solidPNG(t, 256, color.NRGBA{R: 0x80, G: 0xFF, B: 0x40, A: 0xFF}))
	}
	must.NoError(t, pack.Close())

	biomes := `{"format": 1, "biomes": {"minecraft:plains": {"temperature": 0.8, "downfall": 0.4, "water": "#3f76e4"}}}`
	return out.Bytes(), []byte(biomes)
}

// testColours returns how testPack's blocks look.
func testColours(t *testing.T) *Colours {
	t.Helper()

	pack, biomes := testPack(t)
	reader, err := zip.NewReader(bytes.NewReader(pack), int64(len(pack)))
	must.NoError(t, err)
	colours, err := LoadColours(reader, biomes)
	must.NoError(t, err)
	return colours
}

func addFile(t *testing.T, pack *zip.Writer, name string, data []byte) {
	t.Helper()

	file, err := pack.Create(name)
	must.NoError(t, err)
	_, err = file.Write(data)
	must.NoError(t, err)
}

func asJSON(t *testing.T, value any) []byte {
	t.Helper()

	data, err := json.Marshal(value)
	must.NoError(t, err)
	return data
}

func solidPNG(t *testing.T, width int, colour color.NRGBA) []byte {
	t.Helper()

	img := image.NewNRGBA(image.Rect(0, 0, width, width))
	for y := range width {
		for x := range width {
			img.SetNRGBA(x, y, colour)
		}
	}
	var out bytes.Buffer
	must.NoError(t, png.Encode(&out, img))
	return out.Bytes()
}
