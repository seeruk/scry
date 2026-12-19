package connector

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/status"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/world"
	"github.com/shoenig/test/must"
)

func TestHandler_chunks(t *testing.T) {
	message, err := chunk.Marshal(chunk.Message{MinY: -64, Chunks: []chunk.Chunk{{}}})
	must.NoError(t, err)

	const stored = "worlds/one/maps/overworld/r.0.0/t.0.0.gz"

	t.Run("should store the chunks it's sent", func(t *testing.T) {
		handler, folder := newHandler(t)

		reply := send(handler, chunksRequest(message))

		must.Eq(t, http.StatusNoContent, reply.Code)
		must.FileExists(t, filepath.Join(folder, stored))
	})

	t.Run("should work out passages for cave maps, and leave them out for others", func(t *testing.T) {
		handler, folder := newHandler(t)
		list := `{"format":1,"maps":[{"id":"caves","name":"Caves","kind":"cave","scale":1,` +
			`"lighting":{"block_light_colour":"#ffd88c"}}]}`
		must.Eq(t, http.StatusNoContent, send(handler, request(http.MethodPut, "maps", []byte(list))).Code)
		floor := chunk.Chunk{Blocks: []chunk.Block{{X: 0, Y: -64, Z: 0, Sides: chunk.Up}}, Light: []byte{0xF0}}
		// Passages that are sent aren't kept on either map
		floor.Passages = []byte{1, 2, 3, 4, 5, 6}
		sent, err := chunk.Marshal(chunk.Message{MinY: -64, Chunks: []chunk.Chunk{floor}})
		must.NoError(t, err)

		for _, mapID := range []string{"caves", "overworld"} {
			r := request(http.MethodPost, "maps/"+mapID+"/chunks", sent)
			r.Header.Set("Content-Encoding", "gzip")
			must.Eq(t, http.StatusNoContent, send(handler, r).Code)
		}

		must.Eq(t, floor.FindPassages(-64), storedChunk(t, folder, "caves").Passages)
		must.Nil(t, storedChunk(t, folder, "overworld").Passages)
	})

	t.Run("should keep banners apart from tiles", func(t *testing.T) {
		handler, folder := newHandler(t)
		named := chunk.Chunk{
			Blocks:  []chunk.Block{{X: 3, Y: 70, Z: 5, State: "minecraft:red_banner[rotation=0]", Sides: chunk.Up}},
			Light:   []byte{0xF0},
			Banners: []chunk.Banner{{Block: 0, Colour: "red", Name: "Home"}},
		}
		sent, err := chunk.Marshal(chunk.Message{MinY: -64, Chunks: []chunk.Chunk{named}})
		must.NoError(t, err)

		must.Eq(t, http.StatusNoContent, send(handler, chunksRequest(sent)).Code)

		must.Nil(t, storedChunk(t, folder, "overworld").Banners)
		banners, err := os.ReadFile(filepath.Join(folder, "worlds/one/maps/overworld/banners.json"))
		must.NoError(t, err)
		must.StrContains(t, string(banners), `"name":"Home"`)
	})

	t.Run("should reply with an error if the chunks can't be stored", func(t *testing.T) {
		handler, folder := newHandler(t)
		must.NoError(t, os.WriteFile(filepath.Join(folder, "worlds/one/maps"), nil, 0o600))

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
			"another world's key": {
				change: func(r *http.Request) { r.Header.Set("Authorization", "Bearer other-key") },
				body:   message,
				want:   http.StatusUnauthorized,
			},
			"a world that isn't in the config": {
				change: func(r *http.Request) { r.URL.Path = "/connector/worlds/nowhere/maps/overworld/chunks" },
				body:   message,
				want:   http.StatusUnauthorized,
			},
			"an archived world": {
				change: func(r *http.Request) {
					r.URL.Path = "/connector/worlds/old/maps/overworld/chunks"
					r.Header.Set("Authorization", "Bearer old-key")
				},
				body: message,
				want: http.StatusUnauthorized,
			},
			"not gzip": {
				change: func(r *http.Request) { r.Header.Del("Content-Encoding") },
				body:   message,
				want:   http.StatusUnsupportedMediaType,
			},
			"unsafe map ID": {
				change: func(r *http.Request) { r.URL.Path = "/connector/worlds/one/maps/Over.world/chunks" },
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
				must.SliceEmpty(t, filesIn(t, folder))
			})
		}
	})
}

func TestHandler_assetPack(t *testing.T) {
	pack := assetPack(t, `{"format": 1}`)

	t.Run("should store the asset pack it's sent, and describe it by its hash", func(t *testing.T) {
		handler, folder := newHandler(t)
		must.Eq(t, http.StatusNotFound, send(handler, request(http.MethodHead, "asset-pack", nil)).Code)

		must.Eq(t, http.StatusNoContent, send(handler, request(http.MethodPut, "asset-pack", pack)).Code)

		stored, err := os.ReadFile(filepath.Join(folder, "worlds/one/asset-pack.zip"))
		must.NoError(t, err)
		must.Eq(t, pack, stored)
		reply := send(handler, request(http.MethodHead, "asset-pack", nil))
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
				send(handler, request(http.MethodPut, "asset-pack", pack))

				must.Eq(t, tt.want, send(handler, request(http.MethodPut, "asset-pack", tt.body)).Code)

				stored, err := os.ReadFile(filepath.Join(folder, "worlds/one/asset-pack.zip"))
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

			must.Eq(t, tt.want, send(handler, request(http.MethodPut, "biomes", []byte(tt.body))).Code)

			stored, _ := os.ReadFile(filepath.Join(folder, "worlds/one/biomes.json"))
			if tt.want == http.StatusNoContent {
				must.Eq(t, tt.body, string(stored))
			} else {
				must.SliceEmpty(t, stored)
			}
		})
	}
}

func TestHandler_maps(t *testing.T) {
	list := `{"format":1,"maps":[{"id":"end","name":"End","kind":"cave","scale":1,` +
		`"lighting":{"block_light_colour":"#ffd88c"}}]}`
	tests := map[string]struct {
		body string
		want int
	}{
		"a list":             {body: list, want: http.StatusNoContent},
		"unsupported format": {body: `{"format":2,"maps":[]}`, want: http.StatusUnsupportedMediaType},
		"damaged": {
			body: `{"format":1,"maps":[{"id":"../up","name":"Up","scale":1}]}`,
			want: http.StatusBadRequest,
		},
	}

	for name, tt := range tests {
		t.Run("should only store a list that can be used: "+name, func(t *testing.T) {
			handler, folder := newHandler(t)
			must.Eq(t, tt.want, send(handler, request(http.MethodPut, "maps", []byte(tt.body))).Code)

			stored, _ := os.ReadFile(filepath.Join(folder, "worlds/one/maps.json"))
			if tt.want == http.StatusNoContent {
				must.Eq(t, tt.body, string(stored))
			} else {
				must.SliceEmpty(t, stored)
			}
		})
	}
}

func TestHandler_status(t *testing.T) {
	tests := map[string]struct {
		body string
		want int
	}{
		"status": {
			body: `{"format":1,"running":true,"clocks":[{"id":"minecraft:overworld","ticks":1000,"ticks_per_second":20}]}`,
			want: http.StatusNoContent,
		},
		"unsupported format": {body: `{"format":2,"running":true}`, want: http.StatusUnsupportedMediaType},
		"damaged":            {body: `{"format":1,"running":true,"clocks":[{"ticks":1000}]}`, want: http.StatusBadRequest},
	}

	for name, tt := range tests {
		t.Run("should only accept statuses that can be used: "+name, func(t *testing.T) {
			handler, _ := newHandler(t)
			must.Eq(t, tt.want, send(handler, request(http.MethodPut, "status", []byte(tt.body))).Code)
		})
	}

	t.Run("should tell the connector to wait if it sends too often", func(t *testing.T) {
		handler, _ := newHandler(t)
		var reply *httptest.ResponseRecorder
		for range 5 {
			reply = send(handler, request(http.MethodPut, "status", []byte(`{"format":1,"running":true}`)))
		}

		must.Eq(t, http.StatusTooManyRequests, reply.Code)
		must.Eq(t, "1", reply.Header().Get("Retry-After"))
	})
}

func TestHandler_layers(t *testing.T) {
	tests := map[string]struct {
		body string
		want int
	}{
		"layers":             {body: `{"format":1,"layers":[]}`, want: http.StatusNoContent},
		"unsupported format": {body: `{"format":2,"layers":[]}`, want: http.StatusUnsupportedMediaType},
		"damaged":            {body: `{"format":1,"layers":[{"id":"zones"}]}`, want: http.StatusBadRequest},
	}

	for name, tt := range tests {
		t.Run("should only accept layers that can be used: "+name, func(t *testing.T) {
			handler, _ := newHandler(t)
			must.Eq(t, tt.want, send(handler, request(http.MethodPut, "layers", []byte(tt.body))).Code)
		})
	}

	t.Run("should keep them in the world's folder", func(t *testing.T) {
		handler, folder := newHandler(t)

		send(handler, request(http.MethodPut, "layers", []byte(`{"format":1,"layers":[]}`)))

		must.FileExists(t, filepath.Join(folder, "worlds/one/layers.json"))
	})

	t.Run("should tell the connector to wait if it sends too often", func(t *testing.T) {
		handler, _ := newHandler(t)
		var reply *httptest.ResponseRecorder
		for range 3 {
			reply = send(handler, request(http.MethodPut, "layers", []byte(`{"format":1,"layers":[]}`)))
		}

		must.Eq(t, http.StatusTooManyRequests, reply.Code)
		must.Eq(t, "1", reply.Header().Get("Retry-After"))
	})
}

func TestHandler_formats(t *testing.T) {
	t.Run("should list the newest version of each format that it reads, without a key", func(t *testing.T) {
		handler, _ := newHandler(t)

		reply := send(handler, httptest.NewRequest(http.MethodGet, "/connector/formats", nil))

		must.Eq(t, http.StatusOK, reply.Code)
		var listed map[string]int
		must.NoError(t, json.Unmarshal(reply.Body.Bytes(), &listed))
		must.Eq(t, map[string]int{"maps": 1, "chunks": 1, "asset_pack": 1, "biomes": 1, "status": 1, "layers": 1}, listed)
	})

	t.Run("should say which version it reads up to when it refuses a format", func(t *testing.T) {
		handler, _ := newHandler(t)

		reply := send(handler, request(http.MethodPut, "status", []byte(`{"format":2,"running":true}`)))

		must.Eq(t, http.StatusUnsupportedMediaType, reply.Code)
		must.StrContains(t, reply.Body.String(), "2. This service reads status up to version 1")
	})
}

// newHandler returns a handler for the worlds "one", with the key "test-key", "other", with
// "other-key", and "old", which is archived, with "old-key". It also returns the storage folder.
func newHandler(t *testing.T) (http.Handler, string) {
	t.Helper()

	folder := t.TempDir()
	opened, err := storage.OpenFolder(folder)
	must.NoError(t, err)
	open := func(id, key string, archived bool) *world.World {
		worldFolder, err := opened.OpenFolder("worlds/" + id)
		must.NoError(t, err)
		shown := status.Shown{Players: true, Stats: true}
		return world.New(id, id, key, archived, shown, true, true, world.Listing{}, worldFolder)
	}
	one, other, old := open("one", "test-key", false), open("other", "other-key", false), open("old", "old-key", true)
	return NewHandler(world.NewList(one, other, old)), folder
}

// storedChunk returns the chunk at 0, 0 on one of the world "one"'s maps
func storedChunk(t *testing.T, folder, mapID string) chunk.Chunk {
	t.Helper()

	data, err := os.ReadFile(filepath.Join(folder, "worlds/one/maps", mapID, "r.0.0/t.0.0.gz"))
	must.NoError(t, err)
	message, err := chunk.Unmarshal(data)
	must.NoError(t, err)
	must.SliceLen(t, 1, message.Chunks)
	return message.Chunks[0]
}

// filesIn returns the files in a folder, and in the folders in it
func filesIn(t *testing.T, folder string) []string {
	t.Helper()

	var files []string
	err := filepath.WalkDir(folder, func(path string, entry fs.DirEntry, err error) error {
		if err == nil && !entry.IsDir() {
			files = append(files, path)
		}
		return err
	})
	must.NoError(t, err)
	return files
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
	r := request(http.MethodPost, "maps/overworld/chunks", body)
	r.Header.Set("Content-Encoding", "gzip")
	return r
}

// request returns a request to a path under the address of the world "one", with its key.
func request(method, path string, body []byte) *http.Request {
	r := httptest.NewRequest(method, "/connector/worlds/one/"+path, bytes.NewReader(body))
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
