// Package visitor serves maps to visitors.
package visitor

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/seeruk/scry/service/internal/tile"
)

type handler struct {
	tiles *tile.Store
}

// NewHandler returns a handler for visitors' requests, all under /maps/.
func NewHandler(tiles *tile.Store) http.Handler {
	h := &handler{tiles: tiles}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /maps/{map}/tiles/{x}/{z}", h.serveTile)
	return mux
}

func (h *handler) serveTile(w http.ResponseWriter, r *http.Request) {
	pos, ok := tilePos(r)
	if !ok {
		http.NotFound(w, r)
		return
	}

	// Browsers keep tiles, but check each time that they haven't changed
	w.Header().Set("Cache-Control", "no-cache")

	data, err := h.tiles.Read(r.PathValue("map"), pos)
	switch {
	case errors.Is(err, tile.ErrMapID):
		http.NotFound(w, r)
	case errors.Is(err, fs.ErrNotExist):
		// Most of a map's edge hasn't been explored, and browsers log every 404 as an error
		w.WriteHeader(http.StatusNoContent)
	case err != nil:
		slog.ErrorContext(r.Context(), "couldn't read a tile", "error", err)
		http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
	default:
		sendTile(w, r, data)
	}
}

// sendTile sends a tile as it's stored, or only says that it hasn't changed if the browser already
// has it.
func sendTile(w http.ResponseWriter, r *http.Request, data []byte) {
	// It's a hash of the tile, so it stays the same if an import stores the same tile again
	w.Header().Set("ETag", fmt.Sprintf(`"%x"`, sha256.Sum256(data)))
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Encoding", "gzip")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
}

func tilePos(r *http.Request) (tile.Pos, bool) {
	x, xErr := strconv.Atoi(r.PathValue("x"))
	z, zErr := strconv.Atoi(r.PathValue("z"))
	return tile.Pos{X: x, Z: z}, xErr == nil && zErr == nil
}
