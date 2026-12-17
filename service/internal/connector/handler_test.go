package connector

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/clock"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/shoenig/test/must"
)

func TestHandler_chunks(t *testing.T) {
	message, err := chunk.Marshal(chunk.Message{MinY: -64, Chunks: []chunk.Chunk{{}}})
	must.NoError(t, err)

	const stored = "maps/overworld/r.0.0/t.0.0.gz"

	t.Run("should store the chunks it's sent", func(t *testing.T) {
		handler, folder := newHandler(t)

		reply := send(handler, chunksRequest(message))

		must.Eq(t, http.StatusNoContent, reply.Code)
		must.FileExists(t, filepath.Join(folder, stored))
	})

	t.Run("should reply with an error if the chunks can't be stored", func(t *testing.T) {
		handler, folder := newHandler(t)
		must.NoError(t, os.WriteFile(filepath.Join(folder, "maps"), nil, 0o600))

		must.Eq(t, http.StatusInternalServerError, send(handler, chunksRequest(message)).Code)
	})

	t.Run("should refuse requests without storing anything", func(t *testing.T) {
		tests := map[string]struct {
			change func(r *http.Request)
			body   []byte
			want   int
		}{
			"no key": {
				change: func(r *http.Request) { r.Header.Del("Authorization") },
				body:   message,
				want:   http.StatusUnauthorized,
			},
			"wrong key": {
				change: func(r *http.Request) { r.Header.Set("Authorization", "Bearer wrong") },
				body:   message,
				want:   http.StatusUnauthorized,
			},
			"not gzip": {
				change: func(r *http.Request) { r.Header.Del("Content-Encoding") },
				body:   message,
				want:   http.StatusUnsupportedMediaType,
			},
			"unsafe map ID": {
				change: func(r *http.Request) { r.URL.Path = "/connector/maps/Over.world/chunks" },
				body:   message,
				want:   http.StatusNotFound,
			},
			"unsupported version": {body: gzipped(t, []byte{99}), want: http.StatusUnsupportedMediaType},
			"damaged":             {body: message[:len(message)/2], want: http.StatusBadRequest},
			"too big":             {body: make([]byte, maxChunksSize+1), want: http.StatusRequestEntityTooLarge},
		}

		for name, tt := range tests {
			t.Run(name, func(t *testing.T) {
				handler, folder := newHandler(t)
				request := chunksRequest(tt.body)
				if tt.change != nil {
					tt.change(request)
				}

				must.Eq(t, tt.want, send(handler, request).Code)

				entries, err := os.ReadDir(folder)
				must.NoError(t, err)
				must.SliceEmpty(t, entries)
			})
		}
	})
}

func TestHandler_assetPack(t *testing.T) {
	pack := assetPack(t, `{"format": 1}`)

	t.Run("should store the asset pack it's sent, and describe it by its hash", func(t *testing.T) {
		handler, folder := newHandler(t)
		must.Eq(t, http.StatusNotFound, send(handler, request(http.MethodHead, "/connector/asset-pack", nil)).Code)

		must.Eq(t, http.StatusNoContent, send(handler, request(http.MethodPut, "/connector/asset-pack", pack)).Code)

		stored, err := os.ReadFile(filepath.Join(folder, "asset-pack.zip"))
		must.NoError(t, err)
		must.Eq(t, pack, stored)
		reply := send(handler, request(http.MethodHead, "/connector/asset-pack", nil))
		must.Eq(t, http.StatusNoContent, reply.Code)
		must.Eq(t, fmt.Sprintf(`"%x"`, sha256.Sum256(pack)), reply.Header().Get("ETag"))
	})

	t.Run("should keep the asset pack it has if the new one can't be used", func(t *testing.T) {
		tests := map[string]struct {
			body []byte
			want int
		}{
			"unsupported format": {body: assetPack(t, `{"format": 2}`), want: http.StatusUnsupportedMediaType},
			"not a zip":          {body: []byte("pack"), want: http.StatusBadRequest},
			"cut short":          {body: pack[:len(pack)/2], want: http.StatusBadRequest},
			"damaged details":    {body: assetPack(t, `{`), want: http.StatusBadRequest},
		}

		for name, tt := range tests {
			t.Run(name, func(t *testing.T) {
				handler, folder := newHandler(t)
				send(handler, request(http.MethodPut, "/connector/asset-pack", pack))

				must.Eq(t, tt.want, send(handler, request(http.MethodPut, "/connector/asset-pack", tt.body)).Code)

				stored, err := os.ReadFile(filepath.Join(folder, "asset-pack.zip"))
				must.NoError(t, err)
				must.Eq(t, pack, stored)
			})
		}
	})
}

func TestHandler_biomes(t *testing.T) {
	tests := map[string]struct {
		body string
		want int
	}{
		"supported":          {body: `{"format": 1, "biomes": {}}`, want: http.StatusNoContent},
		"unsupported format": {body: `{"format": 2}`, want: http.StatusUnsupportedMediaType},
		"damaged":            {body: `{"format": 1`, want: http.StatusBadRequest},
	}

	for name, tt := range tests {
		t.Run("should only store biomes that can be used: "+name, func(t *testing.T) {
			handler, folder := newHandler(t)

			must.Eq(t, tt.want, send(handler, request(http.MethodPut, "/connector/biomes", []byte(tt.body))).Code)

			stored, _ := os.ReadFile(filepath.Join(folder, "biomes.json"))
			if tt.want == http.StatusNoContent {
				must.Eq(t, tt.body, string(stored))
			} else {
				must.SliceEmpty(t, stored)
			}
		})
	}
}

func TestHandler_maps(t *testing.T) {
	list := `{"maps":[{"id":"end","name":"End","kind":"cave","scale":1,"lighting":{"block_light_colour":"#ffd88c"}}]}`
	tests := map[string]struct {
		body string
		want int
	}{
		"a list":  {body: list, want: http.StatusNoContent},
		"damaged": {body: `{"maps":[{"id":"../up","name":"Up","scale":1}]}`, want: http.StatusBadRequest},
	}

	for name, tt := range tests {
		t.Run("should only store a list that can be used: "+name, func(t *testing.T) {
			handler, folder := newHandler(t)
			must.Eq(t, tt.want, send(handler, request(http.MethodPut, "/connector/maps", []byte(tt.body))).Code)

			stored, _ := os.ReadFile(filepath.Join(folder, "maps.json"))
			if tt.want == http.StatusNoContent {
				must.Eq(t, tt.body, string(stored))
			} else {
				must.SliceEmpty(t, stored)
			}
		})
	}
}

func TestHandler_clocks(t *testing.T) {
	tests := map[string]struct {
		body string
		want int
	}{
		"times": {
			body: `{"clocks":[{"id":"minecraft:overworld","ticks":1000,"ticks_per_second":20}]}`,
			want: http.StatusNoContent,
		},
		"damaged": {body: `{"clocks":[{"ticks":1000}]}`, want: http.StatusBadRequest},
	}

	for name, tt := range tests {
		t.Run("should only accept times that can be used: "+name, func(t *testing.T) {
			handler, _ := newHandler(t)
			must.Eq(t, tt.want, send(handler, request(http.MethodPut, "/connector/clocks", []byte(tt.body))).Code)
		})
	}
}

func newHandler(t *testing.T) (http.Handler, string) {
	t.Helper()

	folder := t.TempDir()
	opened, err := storage.OpenFolder(folder)
	must.NoError(t, err)
	tiles, looks := tile.NewStore(opened), looks.NewStore(opened)
	reliefs := relief.NewBuilder(tiles, looks, relief.NewStore(opened), opened)
	return NewHandler("test-key", clock.NewStore(), maplist.NewStore(opened), tiles, looks, reliefs), folder
}

func gzipped(t *testing.T, data []byte) []byte {
	t.Helper()

	var out bytes.Buffer
	writer := gzip.NewWriter(&out)
	_, err := writer.Write(data)
	must.NoError(t, err)
	must.NoError(t, writer.Close())
	return out.Bytes()
}

func chunksRequest(body []byte) *http.Request {
	r := request(http.MethodPost, "/connector/maps/overworld/chunks", body)
	r.Header.Set("Content-Encoding", "gzip")
	return r
}

// request returns a request with the right key.
func request(method, path string, body []byte) *http.Request {
	r := httptest.NewRequest(method, path, bytes.NewReader(body))
	r.Header.Set("Authorization", "Bearer test-key")
	return r
}

// assetPack returns an asset pack that only has its details.
func assetPack(t *testing.T, details string) []byte {
	t.Helper()

	var out bytes.Buffer
	pack := zip.NewWriter(&out)
	file, err := pack.Create("pack.json")
	must.NoError(t, err)
	_, err = file.Write([]byte(details))
	must.NoError(t, err)
	must.NoError(t, pack.Close())
	return out.Bytes()
}

func send(handler http.Handler, request *http.Request) *httptest.ResponseRecorder {
	reply := httptest.NewRecorder()
	handler.ServeHTTP(reply, request)
	return reply
}
