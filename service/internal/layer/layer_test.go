package layer

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/seeruk/scry/service/internal/storage"
	"github.com/shoenig/test/must"
)

// example is the example in docs/layer-format.md, which the connector's own test writes too
const example = `{
  "format": 1,
  "layers": [
    {
      "id": "seers-resource-zones:zones",
      "name": "Resource zones",
      "colour": "#e8801a",
      "areas": [
        {
          "dimension": "minecraft:overworld",
          "name": "Resource zone",
          "description": "Reset at the start of each month",
          "rectangles": [[-160, -96, -1, 31], [0, -96, 47, -33]]
        }
      ]
    }
  ]
}`

func TestStore_Replace(t *testing.T) {
	t.Run("should keep the layers in the docs' example", func(t *testing.T) {
		store, _ := newStore(t)

		must.NoError(t, store.Replace([]byte(example)))

		layers, err := store.Layers()
		must.NoError(t, err)
		must.Eq(t, []Layer{{
			ID:     "seers-resource-zones:zones",
			Name:   "Resource zones",
			Colour: "#e8801a",
			Areas: []Area{{
				Dimension:   "minecraft:overworld",
				Name:        "Resource zone",
				Description: "Reset at the start of each month",
				Rectangles:  []Rectangle{{-160, -96, -1, 31}, {0, -96, 47, -33}},
			}},
		}}, layers)
	})

	t.Run("should keep them after the service restarts", func(t *testing.T) {
		store, folder := newStore(t)
		must.NoError(t, store.Replace([]byte(example)))

		layers, err := NewStore(folder).Layers()

		must.NoError(t, err)
		must.SliceLen(t, 1, layers)
		must.Eq(t, "Resource zones", layers[0].Name)
	})

	t.Run("should leave out of its file anything that isn't in the format", func(t *testing.T) {
		folder := t.TempDir()
		opened, err := storage.OpenFolder(folder)
		must.NoError(t, err)

		must.NoError(t, NewStore(opened).Replace([]byte(layers(`{"id":"mod:a","name":"A","areas":[],"extra":true}`))))

		data, err := os.ReadFile(filepath.Join(folder, layersFile))
		must.NoError(t, err)
		must.Eq(t, `{"format":1,"layers":[{"id":"mod:a","name":"A","areas":[]}]}`, string(data))
	})

	t.Run("should replace every layer", func(t *testing.T) {
		store, _ := newStore(t)
		must.NoError(t, store.Replace([]byte(example)))
		store.allowed = mostAtOnce

		must.NoError(t, store.Replace([]byte(`{"format":1,"layers":[]}`)))

		layers, err := store.Layers()
		must.NoError(t, err)
		must.Eq(t, []Layer{}, layers)
	})

	tests := map[string]string{
		"not JSON":                   `{"format":1,"layers":[`,
		"no layers field":            `{"format":1}`,
		"an ID that isn't one":       layers(`{"id":"zones","name":"Zones","areas":[]}`),
		"a blank name":               layers(`{"id":"mod:zones","name":" ","areas":[]}`),
		"a name that's too long":     layers(`{"id":"mod:zones","name":"` + strings.Repeat("a", 51) + `","areas":[]}`),
		"a colour that isn't one":    layers(`{"id":"mod:zones","name":"Zones","colour":"orange","areas":[]}`),
		"no areas field":             layers(`{"id":"mod:zones","name":"Zones"}`),
		"two layers with the one ID": layers(`{"id":"mod:a","name":"A","areas":[]},{"id":"mod:a","name":"B","areas":[]}`),
		"an area with no dimension":  layers(zones(`{"name":"Zone","rectangles":[[0,0,15,15]]}`)),
		"an area with no name":       layers(zones(`{"dimension":"minecraft:overworld","rectangles":[[0,0,15,15]]}`)),
		"a description that's too long": layers(zones(`{"dimension":"minecraft:overworld","name":"Zone",` +
			`"description":"` + strings.Repeat("a", 201) + `","rectangles":[[0,0,15,15]]}`)),
		"an area with no rectangles": layers(zones(`{"dimension":"minecraft:overworld","name":"Zone","rectangles":[]}`)),
		"a rectangle with three numbers": layers(zones(
			`{"dimension":"minecraft:overworld","name":"Zone","rectangles":[[0,0,15]]}`)),
		"a back-to-front rectangle": layers(zones(
			`{"dimension":"minecraft:overworld","name":"Zone","rectangles":[[15,0,0,15]]}`)),
	}
	for name, body := range tests {
		t.Run("should refuse layers with "+name, func(t *testing.T) {
			store, _ := newStore(t)
			must.ErrorIs(t, store.Replace([]byte(body)), ErrDamaged)
		})
	}

	t.Run("should count each code point in a name as one character", func(t *testing.T) {
		store, _ := newStore(t)
		must.NoError(t, store.Replace([]byte(layers(`{"id":"mod:maps","name":"`+strings.Repeat("🗺", 50)+`","areas":[]}`))))
	})

	t.Run("should only count as blank what Java does", func(t *testing.T) {
		store, _ := newStore(t)
		must.NoError(t, store.Replace([]byte(layers(`{"id":"mod:a","name":"\u00a0","areas":[]}`))))
		store.allowed = mostAtOnce
		must.ErrorIs(t, store.Replace([]byte(layers(`{"id":"mod:a","name":"\u2003\u001c","areas":[]}`))), ErrDamaged)
	})

	t.Run("should refuse another version of the format", func(t *testing.T) {
		store, _ := newStore(t)
		must.ErrorIs(t, store.Replace([]byte(`{"format":2,"layers":[]}`)), ErrFormat)
	})

	t.Run("should refuse layers that come too often", func(t *testing.T) {
		store, _ := newStore(t)
		now := time.Now()
		store.now = func() time.Time { return now }

		must.NoError(t, store.Replace([]byte(example)))
		must.NoError(t, store.Replace([]byte(example)))
		must.ErrorIs(t, store.Replace([]byte(example)), ErrTooSoon)
		now = now.Add(time.Second)
		must.NoError(t, store.Replace([]byte(example)))
	})
}

func TestStore_Listen(t *testing.T) {
	t.Run("should say when the layers change, but not when the same ones are sent again", func(t *testing.T) {
		store, _ := newStore(t)
		changed, stop := store.Listen()
		defer stop()

		must.NoError(t, store.Replace([]byte(example)))
		<-changed
		must.NoError(t, store.Replace([]byte(example)))

		select {
		case <-changed:
			t.Fatal("it said they changed when they hadn't")
		default:
		}
	})
}

func TestStore_Layers(t *testing.T) {
	t.Run("should have none before the connector sends them", func(t *testing.T) {
		store, _ := newStore(t)

		layers, err := store.Layers()

		must.NoError(t, err)
		must.Eq(t, []Layer{}, layers)
	})

	t.Run("should fail if their file is damaged, until the connector sends them again", func(t *testing.T) {
		store, folder := newStore(t)
		must.NoError(t, folder.Replace(layersFile, []byte("{")))

		_, err := store.Layers()
		must.ErrorIs(t, err, ErrDamaged)

		must.NoError(t, store.Replace([]byte(example)))
		layers, err := store.Layers()
		must.NoError(t, err)
		must.SliceLen(t, 1, layers)
	})
}

// newStore returns a store in a folder of its own, and the folder
func newStore(t *testing.T) (*Store, *storage.Folder) {
	t.Helper()

	folder, err := storage.OpenFolder(t.TempDir())
	must.NoError(t, err)
	return NewStore(folder), folder
}

// layers returns a message with layers in it
func layers(layers string) string {
	return fmt.Sprintf(`{"format":1,"layers":[%s]}`, layers)
}

// zones returns a layer with areas in it
func zones(areas string) string {
	return fmt.Sprintf(`{"id":"mod:zones","name":"Zones","areas":[%s]}`, areas)
}
