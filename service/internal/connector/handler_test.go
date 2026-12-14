package connector

import (
	"bytes"
	"compress/gzip"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/shoenig/test/must"
)

func TestHandler(t *testing.T) {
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
			"unsupported version": {body: zip(t, []byte{99}), want: http.StatusUnsupportedMediaType},
			"damaged":             {body: message[:len(message)/2], want: http.StatusBadRequest},
			"too big":             {body: make([]byte, maxBodySize+1), want: http.StatusRequestEntityTooLarge},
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

func newHandler(t *testing.T) (http.Handler, string) {
	t.Helper()

	folder := t.TempDir()
	store, err := tile.OpenStore(folder)
	must.NoError(t, err)
	return NewHandler("test-key", store), folder
}

func zip(t *testing.T, data []byte) []byte {
	t.Helper()

	var out bytes.Buffer
	writer := gzip.NewWriter(&out)
	_, err := writer.Write(data)
	must.NoError(t, err)
	must.NoError(t, writer.Close())
	return out.Bytes()
}

func chunksRequest(body []byte) *http.Request {
	request := httptest.NewRequest(http.MethodPost, "/connector/maps/overworld/chunks", bytes.NewReader(body))
	request.Header.Set("Authorization", "Bearer test-key")
	request.Header.Set("Content-Encoding", "gzip")
	return request
}

func send(handler http.Handler, request *http.Request) *httptest.ResponseRecorder {
	reply := httptest.NewRecorder()
	handler.ServeHTTP(reply, request)
	return reply
}
