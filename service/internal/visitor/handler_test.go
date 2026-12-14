package visitor

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/shoenig/test/must"
)

const tilePath = "/maps/overworld/tiles/-1/2"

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

func newHandler(t *testing.T) (http.Handler, *tile.Store, string) {
	t.Helper()

	folder := t.TempDir()
	opened, err := storage.OpenFolder(folder)
	must.NoError(t, err)
	tiles := tile.NewStore(opened)
	return NewHandler(tiles, looks.NewStore(opened)), tiles, folder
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
