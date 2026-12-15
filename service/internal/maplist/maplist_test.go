package maplist

import (
	"testing"

	"github.com/shoenig/test/must"

	"github.com/seeruk/scry/service/internal/storage"
)

const nether = `{"maps":[{"id":"nether","name":"Nether","dimension":"minecraft:the_nether","scale":8}]}`

func newStore(t *testing.T) (*Store, *storage.Folder) {
	t.Helper()
	folder, err := storage.OpenFolder(t.TempDir())
	must.NoError(t, err)
	return NewStore(folder), folder
}

func TestStore_List_olderConnectors(t *testing.T) {
	store, _ := newStore(t)

	maps, err := store.List()
	must.NoError(t, err)
	must.Eq(t, older, maps)
}

func TestStore_Replace(t *testing.T) {
	store, folder := newStore(t)
	must.NoError(t, store.Replace([]byte(nether)))

	want := []Map{{ID: "nether", Name: "Nether", Dimension: "minecraft:the_nether", Scale: 8}}
	maps, err := store.List()
	must.NoError(t, err)
	must.Eq(t, want, maps)

	// It's kept for next time
	maps, err = NewStore(folder).List()
	must.NoError(t, err)
	must.Eq(t, want, maps)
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

func TestStore_Replace_damaged(t *testing.T) {
	store, _ := newStore(t)
	for _, data := range []string{
		`not json`,
		`{}`,
		`{"maps":[{"id":"../up","name":"Up","scale":1}]}`,
		`{"maps":[{"id":"nameless","scale":1}]}`,
		`{"maps":[{"id":"flat","name":"Flat","scale":0}]}`,
	} {
		must.ErrorIs(t, store.Replace([]byte(data)), ErrDamaged, must.Sprint(data))
	}

	maps, err := store.List()
	must.NoError(t, err)
	must.Eq(t, older, maps)
}
