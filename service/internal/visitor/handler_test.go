package visitor

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
	"time"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/clock"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/shoenig/test/must"
)

const tilePath = "/maps/overworld/tiles/-1/2"

// overworld is the list of maps that the handlers start with, as the connector would send it
const overworld = `{"maps":[{"id":"overworld","name":"Overworld","dimension":"minecraft:overworld","kind":"surface",` +
	`"scale":1,"lighting":{"block_light_colour":"#ffd88c"}}]}`

func TestHandler_tiles(t *testing.T) {
	t.Run("should serve a tile as it's stored", func(t *testing.T) {
		handler, store, _ := newHandler(t)
		storeTile(t, store, 100)

		reply := get(handler, tilePath, "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "gzip", reply.Header().Get("Content-Encoding"))
		stored, err := store.Read("overworld", tile.Pos{X: -1, Z: 2})
		must.NoError(t, err)
		must.Eq(t, stored, reply.Body.Bytes())
	})

	t.Run("should only send a tile again once it's changed", func(t *testing.T) {
		handler, store, _ := newHandler(t)
		storeTile(t, store, 100)
		etag := get(handler, tilePath, "").Header().Get("ETag")

		storeTile(t, store, 100)
		unchanged := get(handler, tilePath, etag)
		must.Eq(t, http.StatusNotModified, unchanged.Code)
		must.Eq(t, 0, unchanged.Body.Len())

		storeTile(t, store, 101)
		must.Eq(t, http.StatusOK, get(handler, tilePath, etag).Code)
	})

	t.Run("should have browsers check for changes", func(t *testing.T) {
		handler, store, _ := newHandler(t)
		must.Eq(t, "no-cache", get(handler, tilePath, "").Header().Get("Cache-Control"))

		storeTile(t, store, 100)
		must.Eq(t, "no-cache", get(handler, tilePath, "").Header().Get("Cache-Control"))
	})

	t.Run("should reply with the right status without a tile", func(t *testing.T) {
		tests := map[string]struct {
			path string
			want int
		}{
			"unexplored":    {path: "/maps/overworld/tiles/5/5", want: http.StatusNoContent},
			"not a number":  {path: "/maps/overworld/tiles/a/5", want: http.StatusNotFound},
			"unsafe map ID": {path: "/maps/Over.world/tiles/5/5", want: http.StatusNotFound},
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
		must.NoError(t, os.MkdirAll(filepath.Join(folder, "maps/overworld/r.-1.0/t.-1.2.gz"), 0o750))

		must.Eq(t, http.StatusInternalServerError, get(handler, tilePath, "").Code)
	})
}

func TestHandler_reliefs(t *testing.T) {
	t.Run("should serve a relief as it's stored", func(t *testing.T) {
		handler, folder := newReliefHandler(t)
		store := relief.NewStore(folder)
		must.NoError(t, store.Replace("overworld", relief.Pos{Level: 3, X: -1, Z: 2}, relief.Relief{}))

		reply := get(handler, "/maps/overworld/reliefs/3/-1/2", "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "gzip", reply.Header().Get("Content-Encoding"))
		must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))
		stored, err := store.Read("overworld", relief.Pos{Level: 3, X: -1, Z: 2})
		must.NoError(t, err)
		must.Eq(t, stored, reply.Body.Bytes())
	})

	t.Run("should reply with the right status without a relief", func(t *testing.T) {
		tests := map[string]struct {
			path string
			want int
		}{
			"unexplored":       {path: "/maps/overworld/reliefs/0/5/5", want: http.StatusNoContent},
			"not a level":      {path: "/maps/overworld/reliefs/a/5/5", want: http.StatusNotFound},
			"too high a level": {path: "/maps/overworld/reliefs/13/5/5", want: http.StatusNotFound},
			"unsafe map ID":    {path: "/maps/Over.world/reliefs/0/5/5", want: http.StatusNotFound},
		}

		for name, tt := range tests {
			t.Run(name, func(t *testing.T) {
				handler, _ := newReliefHandler(t)
				must.Eq(t, tt.want, get(handler, tt.path, "").Code)
			})
		}
	})
}

func TestHandler_maps(t *testing.T) {
	t.Run("should list the maps that the connector sent", func(t *testing.T) {
		handler, _, _ := newHandler(t)

		reply := get(handler, "/maps", "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))
		must.StrContains(t, reply.Body.String(), `"id":"overworld"`)
	})

	t.Run("should only serve maps in the list", func(t *testing.T) {
		handler, store, folder := newHandler(t)
		storeTile(t, store, 100)
		list := `{"maps":[{"id":"nether","name":"Nether","dimension":"minecraft:the_nether","kind":"cave","scale":8,` +
			`"lighting":{"block_light_colour":"#ffd88c"}}]}`
		must.NoError(t, os.WriteFile(filepath.Join(folder, "maps.json"), []byte(list), 0o600))

		must.Eq(t, http.StatusNotFound, get(handler, tilePath, "").Code)
		must.Eq(t, http.StatusNotFound, get(handler, "/maps/overworld/reliefs/0/0/0", "").Code)
		must.StrContains(t, get(handler, "/maps", "").Body.String(), `"id":"nether"`)
	})
}

func TestHandler_clocks(t *testing.T) {
	t.Run("should serve the times on the server's clocks", func(t *testing.T) {
		clocks := clock.NewStore()
		must.NoError(t, clocks.Replace([]byte(`{"clocks":[{"id":"minecraft:overworld","ticks":1000}]}`)))
		opened, err := storage.OpenFolder(t.TempDir())
		must.NoError(t, err)
		handler := NewHandler(
			clocks, maplist.NewStore(opened), tile.NewStore(opened), relief.NewStore(opened),
			looks.NewStore(opened), fstest.MapFS{},
		)

		reply := get(handler, "/clocks", "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "no-store", reply.Header().Get("Cache-Control"))
		must.StrContains(t, reply.Body.String(), `"id":"minecraft:overworld","ticks":1000`)
	})
}

func TestHandler_looks(t *testing.T) {
	for path, file := range map[string]string{
		"/asset-pack": "asset-pack.zip",
		"/biomes":     "biomes.json",
	} {
		t.Run("should serve "+path+", and only send it again once it's changed", func(t *testing.T) {
			handler, _, folder := newHandler(t)
			must.Eq(t, http.StatusNotFound, get(handler, path, "").Code)
			// Put there by hand, as an owner can
			stored := filepath.Join(folder, file)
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
		reply := get(NewHandler(nil, nil, nil, nil, nil, page), "/", "")
		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "the page", reply.Body.String())
		must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))
	})

	t.Run("should have browsers keep what the page is made of", func(t *testing.T) {
		reply := get(NewHandler(nil, nil, nil, nil, nil, page), "/assets/index-1a2b.js", "")
		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "its code", reply.Body.String())
		must.StrContains(t, reply.Header().Get("Cache-Control"), "immutable")
	})

	t.Run("should not have browsers keep that something's missing", func(t *testing.T) {
		reply := get(NewHandler(nil, nil, nil, nil, nil, page), "/assets/index-0000.js", "")
		must.Eq(t, http.StatusNotFound, reply.Code)
		must.Eq(t, "", reply.Header().Get("Cache-Control"))
	})

	t.Run("should say so if the page wasn't built", func(t *testing.T) {
		reply := get(NewHandler(nil, nil, nil, nil, nil, fstest.MapFS{}), "/", "")
		must.Eq(t, http.StatusNotFound, reply.Code)
		must.StrContains(t, reply.Body.String(), "wasn't built")
	})
}

func newHandler(t *testing.T) (http.Handler, *tile.Store, string) {
	t.Helper()

	folder := t.TempDir()
	opened, err := storage.OpenFolder(folder)
	must.NoError(t, err)
	must.NoError(t, opened.Replace("maps.json", []byte(overworld)))
	tiles := tile.NewStore(opened)
	handler := NewHandler(
		clock.NewStore(), maplist.NewStore(opened), tiles, relief.NewStore(opened), looks.NewStore(opened), fstest.MapFS{},
	)
	return handler, tiles, folder
}

func newReliefHandler(t *testing.T) (http.Handler, *storage.Folder) {
	t.Helper()

	opened, err := storage.OpenFolder(t.TempDir())
	must.NoError(t, err)
	must.NoError(t, opened.Replace("maps.json", []byte(overworld)))
	handler := NewHandler(
		clock.NewStore(), maplist.NewStore(opened), tile.NewStore(opened), relief.NewStore(opened),
		looks.NewStore(opened), fstest.MapFS{},
	)
	return handler, opened
}

// storeTile stores the tile at tilePath, with a block at the given height.
func storeTile(t *testing.T, store *tile.Store, y int) {
	t.Helper()

	c := chunk.Chunk{
		Pos:    chunk.Pos{X: -8, Z: 16},
		Blocks: []chunk.Block{{Y: y, State: "minecraft:stone", Sides: chunk.Up}},
		Light:  []byte{0xF0},
	}
	must.NoError(t, store.ReplaceChunks(t.Context(), "overworld", chunk.Message{Chunks: []chunk.Chunk{c}}))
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
