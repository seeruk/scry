package maplist

import (
	"testing"

	"github.com/shoenig/test/must"

	"github.com/seeruk/scry/service/internal/storage"
)

// lit is a map's lighting, for lists that don't test it
const lit = `"lighting":{"block_light_colour":"#ffd88c"}`

const nether = `{"format":1,"maps":[{"id":"nether","name":"Nether","dimension":"minecraft:the_nether",` +
	`"kind":"cave","scale":8,` + lit + `}]}`

func newStore(t *testing.T) (*Store, *storage.Folder) {
	t.Helper()
	folder, err := storage.OpenFolder(t.TempDir())
	must.NoError(t, err)
	return NewStore(folder), folder
}

func TestStore_List_beforeAnySent(t *testing.T) {
	store, _ := newStore(t)

	maps, err := store.List()
	must.NoError(t, err)
	must.Eq(t, []Map{}, maps)
}

func TestStore_Replace(t *testing.T) {
	store, folder := newStore(t)
	must.NoError(t, store.Replace([]byte(nether)))

	want := []Map{{
		ID: "nether", Name: "Nether", Dimension: "minecraft:the_nether", Kind: Cave, Scale: 8,
		Lighting: Lighting{BlockLightColour: "#ffd88c"},
	}}
	maps, err := store.List()
	must.NoError(t, err)
	must.Eq(t, want, maps)

	// It's kept for next time
	maps, err = NewStore(folder).List()
	must.NoError(t, err)
	must.Eq(t, want, maps)
}

func TestStore_DimensionNames(t *testing.T) {
	store, folder := newStore(t)
	list := `{"format":1,"maps":[],"dimensions":[{"id":"aether:the_aether","name":"The Aether"}]}`
	must.NoError(t, store.Replace([]byte(list)))

	want := map[string]string{"aether:the_aether": "The Aether"}
	names, err := store.DimensionNames()
	must.NoError(t, err)
	must.Eq(t, want, names)

	// They're kept for next time
	names, err = NewStore(folder).DimensionNames()
	must.NoError(t, err)
	must.Eq(t, want, names)
}

func TestStore_DimensionNames_noneSent(t *testing.T) {
	store, _ := newStore(t)
	must.NoError(t, store.Replace([]byte(nether)))

	names, err := store.DimensionNames()
	must.NoError(t, err)
	must.MapEmpty(t, names)
}

func TestStore_Replace_lighting(t *testing.T) {
	store, _ := newStore(t)
	list := `{"format":1,"maps":[{"id":"overworld","name":"Overworld","kind":"surface","scale":1,` +
		`"lighting":{"block_light_colour":"#ffd88c",` +
		`"day":{"clock":"minecraft:overworld","ticks":24000,"strengths":[1,0.24],"colours":["#ffffff","#7a7aff"]}}}]}`
	must.NoError(t, store.Replace([]byte(list)))

	maps, err := store.List()
	must.NoError(t, err)
	must.Eq(t, Lighting{BlockLightColour: "#ffd88c", Day: &Day{
		Clock: "minecraft:overworld", Ticks: 24000, Strengths: []float64{1, 0.24}, Colours: []string{"#ffffff", "#7a7aff"},
	}}, maps[0].Lighting)
}

func TestStore_Get(t *testing.T) {
	store, _ := newStore(t)
	must.NoError(t, store.Replace([]byte(nether)))

	shown, has, err := store.Get("nether")
	must.NoError(t, err)
	must.True(t, has)
	must.Eq(t, Cave, shown.Kind)
	_, has, err = store.Get("overworld")
	must.NoError(t, err)
	must.False(t, has)
}

func TestStore_Has(t *testing.T) {
	store, _ := newStore(t)
	must.NoError(t, store.Replace([]byte(nether)))

	has, err := store.Has("nether")
	must.NoError(t, err)
	must.True(t, has)
	has, err = store.Has("overworld")
	must.NoError(t, err)
	must.False(t, has)
}

func TestStore_Replace_format(t *testing.T) {
	store, _ := newStore(t)
	for _, data := range []string{`{"maps":[]}`, `{"format":2,"maps":[]}`} {
		must.ErrorIs(t, store.Replace([]byte(data)), ErrFormat, must.Sprint(data))
	}
}

func TestStore_Replace_damaged(t *testing.T) {
	store, _ := newStore(t)
	for _, data := range []string{
		`not json`,
		`{"format":1}`,
		`{"format":1,"maps":[{"id":"../up","name":"Up","kind":"surface","scale":1,` + lit + `}]}`,
		`{"format":1,"maps":[{"id":"nameless","kind":"surface","scale":1,` + lit + `}]}`,
		`{"format":1,"maps":[{"id":"flat","name":"Flat","kind":"surface","scale":0,` + lit + `}]}`,
		`{"format":1,"maps":[{"id":"kindless","name":"Kindless","scale":1,` + lit + `}]}`,
		`{"format":1,"maps":[{"id":"sky","name":"Sky","kind":"sky","scale":1,` + lit + `}]}`,
		`{"format":1,"maps":[{"id":"unlit","name":"Unlit","kind":"surface","scale":1}]}`,
		`{"format":1,"maps":[{"id":"grey","name":"Grey","kind":"surface","scale":1,` +
			`"lighting":{"block_light_colour":"grey"}}]}`,
		`{"format":1,"maps":[{"id":"short","name":"Short","kind":"surface","scale":1,` +
			`"lighting":{"block_light_colour":"#ffd88c",` +
			`"day":{"clock":"minecraft:overworld","ticks":24000,"strengths":[1,0.24],"colours":["#ffffff"]}}}]}`,
		`{"format":1,"maps":[],"dimensions":[{"id":"aether:the_aether"}]}`,
		`{"format":1,"maps":[],"dimensions":[{"name":"The Aether"}]}`,
	} {
		must.ErrorIs(t, store.Replace([]byte(data)), ErrDamaged, must.Sprint(data))
	}

	maps, err := store.List()
	must.NoError(t, err)
	must.Eq(t, []Map{}, maps)
}
