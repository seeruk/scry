// Package connector receives what the connector sends.
package connector

import (
	"context"
	"crypto/subtle"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"path"
	"strings"

	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/clock"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/tile"
)

// The most that can be sent at once, which is far more than the connector does
const (
	// A tile's chunks are 35 to 60 KB
	maxChunksSize = 4 << 20
	// The game's own textures are about 2 MB, but a resource pack's can be much bigger
	maxAssetPackSize = 128 << 20
	// The game's own biomes are about 6 KB
	maxBiomesSize = 4 << 20
	// A map's details are about 4 KB, most of which is how it's lit through the day
	maxMapsSize = 1 << 20
	// A clock's time is about 70 bytes
	maxClocksSize = 64 << 10
)

type handler struct {
	clocks  *clock.Store
	maps    *maplist.Store
	tiles   *tile.Store
	looks   *looks.Store
	reliefs *relief.Builder
}

// NewHandler returns a handler for the connector's requests, all under /connector/. Requests
// without the right key are refused. What's stored has its reliefs built again by reliefs.
func NewHandler(
	key string,
	clocks *clock.Store,
	maps *maplist.Store,
	tiles *tile.Store,
	looks *looks.Store,
	reliefs *relief.Builder,
) http.Handler {
	h := &handler{clocks: clocks, maps: maps, tiles: tiles, looks: looks, reliefs: reliefs}

	mux := http.NewServeMux()
	mux.HandleFunc("PUT /connector/maps", receive("list of maps", maxMapsSize, h.storeMaps))
	mux.HandleFunc("POST /connector/maps/{map}/chunks", receive("chunks", maxChunksSize, h.storeChunks))
	mux.HandleFunc("HEAD /connector/asset-pack", h.describeAssetPack)
	mux.HandleFunc("PUT /connector/asset-pack", receive("asset pack", maxAssetPackSize, h.storeAssetPack))
	mux.HandleFunc("PUT /connector/biomes", receive("biomes", maxBiomesSize, h.storeBiomes))
	mux.HandleFunc("PUT /connector/clocks", receive("clocks", maxClocksSize, h.storeClocks))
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

// receive returns a handler that passes each request's body to store, then replies with the status
// that store returns. In the log, the body is called what.
func receive(what string, maxSize int64, store func(r *http.Request, body []byte) (int, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		status, body, err := readBody(w, r, maxSize)
		if err == nil {
			status, err = store(r, body)
		}

		if r.Context().Err() != nil {
			slog.DebugContext(r.Context(), "the connector stopped waiting for what it sent to be stored", "what", what)
			return
		}
		if err != nil {
			slog.ErrorContext(r.Context(), "couldn't store what the connector sent",
				"what", what, "status", status, "error", err)
			http.Error(w, http.StatusText(status), status)
			return
		}
		w.WriteHeader(status)
	}
}

// readBody returns what's in a request, or the status to reply with if there's an error.
func readBody(w http.ResponseWriter, r *http.Request, maxSize int64) (int, []byte, error) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSize))
	if _, tooLarge := errors.AsType[*http.MaxBytesError](err); tooLarge {
		return http.StatusRequestEntityTooLarge, nil, err
	}
	if err != nil {
		return http.StatusBadRequest, nil, errslog.Wrap(err, "read request")
	}
	return 0, body, nil
}

func (h *handler) storeChunks(r *http.Request, body []byte) (int, error) {
	if encoding := r.Header.Get("Content-Encoding"); encoding != "gzip" {
		return http.StatusUnsupportedMediaType, errslog.New("chunks must be sent with gzip", "encoding", encoding)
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
	h.reliefs.Outdate(mapID, message.Chunks)
	slog.DebugContext(r.Context(), "stored chunks", "map", mapID, "chunks", len(message.Chunks))
	return http.StatusNoContent, nil
}

func (h *handler) storeClocks(_ *http.Request, body []byte) (int, error) {
	if err := h.clocks.Replace(body); err != nil {
		return http.StatusBadRequest, err
	}
	return http.StatusNoContent, nil
}

func (h *handler) storeMaps(r *http.Request, body []byte) (int, error) {
	err := h.maps.Replace(body)
	if errors.Is(err, maplist.ErrDamaged) {
		return http.StatusBadRequest, err
	}
	if err != nil {
		return http.StatusInternalServerError, err
	}
	slog.DebugContext(r.Context(), "stored the list of maps", "bytes", len(body))
	h.warnAboutHiddenMaps(r.Context())
	return http.StatusNoContent, nil
}

// warnAboutHiddenMaps logs a warning for each map that's stored, but not in the list, as its files
// are kept in case it's put back.
func (h *handler) warnAboutHiddenMaps(ctx context.Context) {
	stored, err := h.tiles.Maps()
	if err != nil {
		slog.ErrorContext(ctx, "couldn't list the stored maps", "error", err)
		return
	}
	for _, id := range stored {
		shown, err := h.maps.Has(id)
		if err == nil && !shown {
			slog.WarnContext(ctx, "a map isn't in the connector's config, so visitors can't see it. "+
				"Delete its folder if it isn't needed", "map", id, "folder", path.Join("maps", id))
		}
	}
}

func (h *handler) storeAssetPack(r *http.Request, body []byte) (int, error) {
	if err := h.looks.ReplaceAssetPack(body); err != nil {
		return looksStatus(err), err
	}
	h.reliefs.CheckLooks()
	slog.InfoContext(r.Context(), "stored a new asset pack", "bytes", len(body))
	return http.StatusNoContent, nil
}

func (h *handler) storeBiomes(r *http.Request, body []byte) (int, error) {
	if err := h.looks.ReplaceBiomes(body); err != nil {
		return looksStatus(err), err
	}
	h.reliefs.CheckLooks()
	slog.DebugContext(r.Context(), "stored biomes", "bytes", len(body))
	return http.StatusNoContent, nil
}

// looksStatus returns the status to reply with when what maps are drawn with can't be stored.
func looksStatus(err error) int {
	switch {
	case errors.Is(err, looks.ErrFormat):
		return http.StatusUnsupportedMediaType
	case errors.Is(err, looks.ErrDamaged):
		return http.StatusBadRequest
	default:
		return http.StatusInternalServerError
	}
}

// describeAssetPack replies with the asset pack's hash, so that the connector can tell if it needs
// to send another.
func (h *handler) describeAssetPack(w http.ResponseWriter, r *http.Request) {
	hash, err := h.looks.AssetPackHash()
	if errors.Is(err, fs.ErrNotExist) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		slog.ErrorContext(r.Context(), "couldn't read the asset pack", "error", err)
		http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
		return
	}
	w.Header().Set("ETag", `"`+hash+`"`)
	w.WriteHeader(http.StatusNoContent)
}
