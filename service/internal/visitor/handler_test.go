package visitor

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
	"time"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/status"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/seeruk/scry/service/internal/world"
	"github.com/shoenig/test/must"
)

const tilePath = "/worlds/one/maps/overworld/tiles/-1/2"

// overworld is the list of maps that the handlers start with, as the connector would send it
const overworld = `{"format":1,"maps":[{"id":"overworld","name":"Overworld","dimension":"minecraft:overworld",` +
	`"kind":"surface","scale":1,` + lit + `}]}`

// lit is a map's lighting, for lists that don't test it
const lit = `"lighting":{"block_light_colour":"#ffd88c"}`

func TestHandler_tiles(t *testing.T) {
	t.Run("should serve a tile as it's stored", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		storeTile(t, one.Tiles, 100)

		reply := get(handler, tilePath, "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "gzip", reply.Header().Get("Content-Encoding"))
		stored, err := one.Tiles.Read("overworld", tile.Pos{X: -1, Z: 2})
		must.NoError(t, err)
		must.Eq(t, stored, reply.Body.Bytes())
	})

	t.Run("should only send a tile again once it's changed", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		storeTile(t, one.Tiles, 100)
		etag := get(handler, tilePath, "").Header().Get("ETag")

		storeTile(t, one.Tiles, 100)
		unchanged := get(handler, tilePath, etag)
		must.Eq(t, http.StatusNotModified, unchanged.Code)
		must.Eq(t, 0, unchanged.Body.Len())

		storeTile(t, one.Tiles, 101)
		must.Eq(t, http.StatusOK, get(handler, tilePath, etag).Code)
	})

	t.Run("should have browsers check for changes", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		must.Eq(t, "no-cache", get(handler, tilePath, "").Header().Get("Cache-Control"))

		storeTile(t, one.Tiles, 100)
		must.Eq(t, "no-cache", get(handler, tilePath, "").Header().Get("Cache-Control"))
	})

	t.Run("should reply with the right status without a tile", func(t *testing.T) {
		tests := map[string]struct {
			path string
			want int
		}{
			"unexplored":    {path: "/worlds/one/maps/overworld/tiles/5/5", want: http.StatusNoContent},
			"not a number":  {path: "/worlds/one/maps/overworld/tiles/a/5", want: http.StatusNotFound},
			"unsafe map ID": {path: "/worlds/one/maps/Over.world/tiles/5/5", want: http.StatusNotFound},
			"no such world": {path: "/worlds/two/maps/overworld/tiles/5/5", want: http.StatusNotFound},
		}

		for name, tt := range tests {
			t.Run(name, func(t *testing.T) {
				handler, _, _ := newHandler(t)
				must.Eq(t, tt.want, get(handler, tt.path, "").Code)
			})
		}
	})

	t.Run("should reply with an error if a tile can't be read", func(t *testing.T) {
		handler, _, folder := newHandler(t)
		// A folder can't be read as a file
		must.NoError(t, os.MkdirAll(filepath.Join(folder, "worlds/one/maps/overworld/r.-1.0/t.-1.2.gz"), 0o750))

		must.Eq(t, http.StatusInternalServerError, get(handler, tilePath, "").Code)
	})
}

func TestHandler_reliefs(t *testing.T) {
	t.Run("should serve a relief as it's stored", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		_, err := one.Reliefs.Replace("overworld", relief.Pos{Level: 3, X: -1, Z: 2}, relief.Relief{})
		must.NoError(t, err)

		reply := get(handler, "/worlds/one/maps/overworld/reliefs/3/-1/2", "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "gzip", reply.Header().Get("Content-Encoding"))
		must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))
		stored, err := one.Reliefs.Read("overworld", relief.Pos{Level: 3, X: -1, Z: 2})
		must.NoError(t, err)
		must.Eq(t, stored, reply.Body.Bytes())
	})

	t.Run("should reply with the right status without a relief", func(t *testing.T) {
		tests := map[string]struct {
			path string
			want int
		}{
			"unexplored":       {path: "/worlds/one/maps/overworld/reliefs/0/5/5", want: http.StatusNoContent},
			"not a level":      {path: "/worlds/one/maps/overworld/reliefs/a/5/5", want: http.StatusNotFound},
			"too high a level": {path: "/worlds/one/maps/overworld/reliefs/13/5/5", want: http.StatusNotFound},
			"unsafe map ID":    {path: "/worlds/one/maps/Over.world/reliefs/0/5/5", want: http.StatusNotFound},
			"no such world":    {path: "/worlds/two/maps/overworld/reliefs/0/5/5", want: http.StatusNotFound},
		}

		for name, tt := range tests {
			t.Run(name, func(t *testing.T) {
				handler, _, _ := newHandler(t)
				must.Eq(t, tt.want, get(handler, tt.path, "").Code)
			})
		}
	})
}

func TestHandler_worlds(t *testing.T) {
	t.Run("should list the worlds in order, each with the maps its connector sent", func(t *testing.T) {
		handler, _, _ := newHandler(t)

		reply := get(handler, "/worlds", "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))
		var listed struct {
			Worlds []struct {
				ID       string `json:"id"`
				Archived bool   `json:"archived"`
				Maps     []struct {
					ID string `json:"id"`
				} `json:"maps"`
			} `json:"worlds"`
		}
		must.NoError(t, json.Unmarshal(reply.Body.Bytes(), &listed))
		must.Len(t, 2, listed.Worlds)
		must.Eq(t, "one", listed.Worlds[0].ID)
		must.False(t, listed.Worlds[0].Archived)
		must.Len(t, 1, listed.Worlds[0].Maps)
		must.Eq(t, "overworld", listed.Worlds[0].Maps[0].ID)
		must.Eq(t, "old", listed.Worlds[1].ID)
		must.True(t, listed.Worlds[1].Archived)
		must.SliceEmpty(t, listed.Worlds[1].Maps)
	})

	t.Run("should list maps and dimensions with the names and accents in the config", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		list := `{"format":1,"maps":[` +
			`{"id":"nether","name":"Nether","dimension":"minecraft:the_nether","kind":"cave","scale":8,` + lit + `},` +
			`{"id":"aether","name":"Aether","dimension":"aether:the_aether","kind":"surface","scale":1,` + lit + `},` +
			`{"id":"aether-caves","name":"Caves","dimension":"aether:the_aether","kind":"cave","scale":1,` + lit + `}` +
			`],"dimensions":[{"id":"aether:the_aether","name":"Aether"}]}`
		must.NoError(t, one.Maps.Replace([]byte(list)))
		one.Listing = world.Listing{
			Accent:         "#a4cc87",
			Maps:           map[string]world.MapListing{"nether": {Name: "Hell", Accent: "#d97878"}},
			DimensionNames: map[string]string{"aether:the_aether": "The Aether"},
		}

		var listed struct {
			Worlds []struct {
				Accent string `json:"accent"`
				Maps   []struct {
					Name   string `json:"name"`
					Accent string `json:"accent"`
				} `json:"maps"`
				Dimensions []struct {
					ID   string `json:"id"`
					Name string `json:"name"`
				} `json:"dimensions"`
			} `json:"worlds"`
		}
		must.NoError(t, json.Unmarshal(get(handler, "/worlds", "").Body.Bytes(), &listed))
		listedOne := listed.Worlds[0]
		must.Eq(t, "#a4cc87", listedOne.Accent)
		must.Eq(t, "Hell", listedOne.Maps[0].Name)
		must.Eq(t, "#d97878", listedOne.Maps[0].Accent)
		must.Eq(t, "Aether", listedOne.Maps[1].Name)
		must.Eq(t, "#a4cc87", listedOne.Maps[1].Accent)
		must.Len(t, 2, listedOne.Dimensions)
		must.Eq(t, "The Nether", listedOne.Dimensions[0].Name)
		must.Eq(t, "The Aether", listedOne.Dimensions[1].Name)
		must.Eq(t, "", listed.Worlds[1].Accent)
	})

	t.Run("should only serve maps in a world's list", func(t *testing.T) {
		handler, one, folder := newHandler(t)
		storeTile(t, one.Tiles, 100)
		list := `{"format":1,"maps":[{"id":"nether","name":"Nether","dimension":"minecraft:the_nether",` +
			`"kind":"cave","scale":8,"lighting":{"block_light_colour":"#ffd88c"}}]}`
		must.NoError(t, os.WriteFile(filepath.Join(folder, "worlds/one/maps.json"), []byte(list), 0o600))

		must.Eq(t, http.StatusNotFound, get(handler, tilePath, "").Code)
		must.Eq(t, http.StatusNotFound, get(handler, "/worlds/one/maps/overworld/reliefs/0/0/0", "").Code)
		must.StrContains(t, get(handler, "/worlds", "").Body.String(), `"id":"nether"`)
	})
}

func TestHandler_faces(t *testing.T) {
	t.Run("should serve a face that's been made", func(t *testing.T) {
		handler, _, folder := newHandler(t)
		must.NoError(t, os.MkdirAll(filepath.Join(folder, "worlds/one/faces"), 0o750))
		must.NoError(t, os.WriteFile(filepath.Join(folder, "worlds/one/faces/1a4a.png"), []byte("face"), 0o600))

		reply := get(handler, "/worlds/one/faces/1a4a", "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "image/png", reply.Header().Get("Content-Type"))
		must.Eq(t, "public, max-age=86400", reply.Header().Get("Cache-Control"))
		must.Eq(t, "face", reply.Body.String())
	})

	t.Run("should have no face that hasn't been made, and isn't a player's", func(t *testing.T) {
		handler, _, _ := newHandler(t)

		for _, face := range []string{"1a4a", "default-0", "NotAHash"} {
			must.Eq(t, http.StatusNotFound, get(handler, "/worlds/one/faces/"+face, "").Code, must.Sprint(face))
		}
	})
}

func TestHandler_looks(t *testing.T) {
	for path, file := range map[string]string{
		"/worlds/one/asset-pack": "asset-pack.zip",
		"/worlds/one/biomes":     "biomes.json",
	} {
		t.Run("should serve "+path+", and only send it again once it's changed", func(t *testing.T) {
			handler, _, folder := newHandler(t)
			must.Eq(t, http.StatusNotFound, get(handler, path, "").Code)
			// Put there by hand, as an owner can
			stored := filepath.Join(folder, "worlds/one", file)
			must.NoError(t, os.WriteFile(stored, []byte("looks"), 0o600))

			reply := get(handler, path, "")
			must.Eq(t, http.StatusOK, reply.Code)
			must.Eq(t, "looks", reply.Body.String())
			must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))

			again := httptest.NewRequest(http.MethodGet, path, nil)
			again.Header.Set("If-Modified-Since", reply.Header().Get("Last-Modified"))
			unchanged := httptest.NewRecorder()
			handler.ServeHTTP(unchanged, again)
			must.Eq(t, http.StatusNotModified, unchanged.Code)

			later := time.Now().Add(time.Minute)
			must.NoError(t, os.Chtimes(stored, later, later))
			changed := httptest.NewRecorder()
			handler.ServeHTTP(changed, again)
			must.Eq(t, http.StatusOK, changed.Code)
		})
	}
}

func TestHandler_page(t *testing.T) {
	page := fstest.MapFS{
		"index.html":           {Data: []byte("the page")},
		"assets/index-1a2b.js": {Data: []byte("its code")},
	}

	t.Run("should have browsers check for a new page each time", func(t *testing.T) {
		reply := get(NewHandler(world.NewList(), page), "/", "")
		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "the page", reply.Body.String())
		must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))
	})

	t.Run("should have browsers keep what the page is made of", func(t *testing.T) {
		reply := get(NewHandler(world.NewList(), page), "/assets/index-1a2b.js", "")
		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "its code", reply.Body.String())
		must.StrContains(t, reply.Header().Get("Cache-Control"), "immutable")
	})

	t.Run("should not have browsers keep that something's missing", func(t *testing.T) {
		reply := get(NewHandler(world.NewList(), page), "/assets/index-0000.js", "")
		must.Eq(t, http.StatusNotFound, reply.Code)
		must.Eq(t, "", reply.Header().Get("Cache-Control"))
	})

	t.Run("should say so if the page wasn't built", func(t *testing.T) {
		reply := get(NewHandler(world.NewList(), fstest.MapFS{}), "/", "")
		must.Eq(t, http.StatusNotFound, reply.Code)
		must.StrContains(t, reply.Body.String(), "wasn't built")
	})
}

// newHandler returns a handler for the worlds "one", whose connector has sent a list with only the
// Overworld, and "old", which is archived. It also returns "one", and the storage folder.
func newHandler(t *testing.T) (http.Handler, *world.World, string) {
	t.Helper()

	folder := t.TempDir()
	opened, err := storage.OpenFolder(folder)
	must.NoError(t, err)
	oneFolder, err := opened.OpenFolder("worlds/one")
	must.NoError(t, err)
	must.NoError(t, oneFolder.Replace("maps.json", []byte(overworld)))
	oldFolder, err := opened.OpenFolder("worlds/old")
	must.NoError(t, err)

	shown := status.Shown{Players: true, Stats: true}
	one := world.New("one", "One", "one-key", false, shown, true, true, world.Listing{}, oneFolder)
	old := world.New("old", "Old", "", true, shown, true, true, world.Listing{}, oldFolder)
	return NewHandler(world.NewList(one, old), fstest.MapFS{}), one, folder
}

// storeTile stores the tile at tilePath, with a block at the given height.
func storeTile(t *testing.T, store *tile.Store, y int) {
	t.Helper()

	c := chunk.Chunk{
		Pos:    chunk.Pos{X: -8, Z: 16},
		Blocks: []chunk.Block{{Y: y, State: "minecraft:stone", Sides: chunk.Up}},
		Light:  []byte{0xF0},
	}
	must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", chunk.Message{Chunks: []chunk.Chunk{c}})))
}

// get requests a path, as a browser that already has what the ETag is for, unless it's empty.
func get(handler http.Handler, path, etag string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodGet, path, nil)
	if etag != "" {
		request.Header.Set("If-None-Match", etag)
	}
	reply := httptest.NewRecorder()
	handler.ServeHTTP(reply, request)
	return reply
}

// errOf returns the error from replacing chunks
func errOf(_ []tile.Pos, err error) error {
	return err
}
