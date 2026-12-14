// Package connector receives what the connector sends.
package connector

import (
	"crypto/subtle"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/tile"
)

// maxBodySize is far more than the connector sends at once, which is 35 to 60 KB for a tile.
const maxBodySize = 4 << 20

type handler struct {
	tiles *tile.Store
}

// NewHandler returns a handler for the connector's requests, all under /connector/. Requests
// without the right key are refused.
func NewHandler(key string, tiles *tile.Store) http.Handler {
	h := &handler{tiles: tiles}

	mux := http.NewServeMux()
	mux.HandleFunc("POST /connector/maps/{map}/chunks", h.receiveChunks)
	return requireKey(key, mux)
}

func requireKey(key string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		given, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		// Comparing them normally takes longer the more of the key is right, which gives it away
		if !ok || subtle.ConstantTimeCompare([]byte(given), []byte(key)) != 1 {
			slog.DebugContext(r.Context(), "refused a request without the right key", "from", r.RemoteAddr)
			w.Header().Set("WWW-Authenticate", "Bearer")
			http.Error(w, "wrong key", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (h *handler) receiveChunks(w http.ResponseWriter, r *http.Request) {
	status, err := h.storeChunks(w, r)
	if r.Context().Err() != nil {
		slog.DebugContext(r.Context(), "the connector stopped waiting for its chunks to be stored")
		return
	}
	if err != nil {
		slog.ErrorContext(r.Context(), "couldn't store chunks from the connector", "status", status, "error", err)
		http.Error(w, http.StatusText(status), status)
		return
	}
	w.WriteHeader(status)
}

// storeChunks stores the chunks in a request, and returns the status to reply with.
func (h *handler) storeChunks(w http.ResponseWriter, r *http.Request) (int, error) {
	if encoding := r.Header.Get("Content-Encoding"); encoding != "gzip" {
		return http.StatusUnsupportedMediaType, errslog.New("chunks must be sent with gzip", "encoding", encoding)
	}

	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodySize))
	if _, tooLarge := errors.AsType[*http.MaxBytesError](err); tooLarge {
		return http.StatusRequestEntityTooLarge, err
	}
	if err != nil {
		return http.StatusBadRequest, errslog.Wrap(err, "read request")
	}

	message, err := chunk.Unmarshal(body)
	if errors.Is(err, chunk.ErrVersion) {
		return http.StatusUnsupportedMediaType, err
	}
	if err != nil {
		return http.StatusBadRequest, err
	}

	mapID := r.PathValue("map")
	err = h.tiles.ReplaceChunks(r.Context(), mapID, message)
	if errors.Is(err, tile.ErrMapID) {
		return http.StatusNotFound, err
	}
	if err != nil {
		return http.StatusInternalServerError, err
	}
	slog.DebugContext(r.Context(), "stored chunks", "map", mapID, "chunks", len(message.Chunks))
	return http.StatusNoContent, nil
}
