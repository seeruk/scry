// Package visitor serves maps to visitors.
package visitor

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/seeruk/scry/service/internal/clock"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/tile"
)

type handler struct {
	clocks  *clock.Store
	maps    *maplist.Store
	tiles   *tile.Store
	reliefs *relief.Store
}

// NewHandler returns a handler for visitors' requests. Only the maps in maps can be seen, and the
// page has the files that Vite built.
func NewHandler(
	clocks *clock.Store,
	maps *maplist.Store,
	tiles *tile.Store,
	reliefs *relief.Store,
	looks *looks.Store,
	page fs.FS,
) http.Handler {
	h := &handler{clocks: clocks, maps: maps, tiles: tiles, reliefs: reliefs}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", servePage(page))
	mux.HandleFunc("GET /assets/", serveAssets(page))
	mux.HandleFunc("GET /asset-pack", serveFile(looks.OpenAssetPack, "application/zip"))
	mux.HandleFunc("GET /biomes", serveFile(looks.OpenBiomes, "application/json"))
	mux.HandleFunc("GET /clocks", h.serveClocks)
	mux.HandleFunc("GET /maps", h.serveMaps)
	mux.HandleFunc("GET /maps/{map}/tiles/{x}/{z}", h.serveTile)
	mux.HandleFunc("GET /maps/{map}/reliefs/{level}/{x}/{z}", h.serveRelief)
	return mux
}

// servePage returns a handler that sends the page, which browsers check for a new version of each
// time.
func servePage(page fs.FS) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, err := fs.Stat(page, "index.html"); err != nil {
			http.Error(w, "The page wasn't built before the service was. See the service's README.", http.StatusNotFound)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFileFS(w, r, page, "index.html")
	}
}

// serveAssets returns a handler that sends what the page is made of. Each file's name has a hash of
// what's in it, so browsers can keep them forever.
func serveAssets(page fs.FS) http.HandlerFunc {
	files := http.FileServerFS(page)
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		files.ServeHTTP(w, r)
	}
}

// serveFile returns a handler that sends the file that open returns, or 404 if it's not there.
func serveFile(open func() (*os.File, error), contentType string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		file, err := open()
		if errors.Is(err, fs.ErrNotExist) {
			http.NotFound(w, r)
			return
		}
		if err != nil {
			replyWithError(w, r, err)
			return
		}
		defer file.Close() //nolint:errcheck // It's only been read

		info, err := file.Stat()
		if err != nil {
			replyWithError(w, r, err)
			return
		}
		// Browsers keep it, but check each time that it hasn't changed, going by when it was stored
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Content-Type", contentType)
		http.ServeContent(w, r, "", info.ModTime(), file)
	}
}

func (h *handler) serveClocks(w http.ResponseWriter, _ *http.Request) {
	// They're the times now, so they're never the same twice
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	// Encoding plain fields can't fail, and a failed write can't be replied to
	_ = json.NewEncoder(w).Encode(struct {
		Clocks []clock.Time `json:"clocks"`
	}{h.clocks.Times()})
}

func (h *handler) serveMaps(w http.ResponseWriter, r *http.Request) {
	maps, err := h.maps.List()
	if err != nil {
		replyWithError(w, r, err)
		return
	}
	// The connector sends it when the server starts, so it can change at any time
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Type", "application/json")
	// Encoding plain fields can't fail, and a failed write can't be replied to
	_ = json.NewEncoder(w).Encode(struct {
		Maps []maplist.Map `json:"maps"`
	}{maps})
}

func (h *handler) serveTile(w http.ResponseWriter, r *http.Request) {
	x, z, ok := position(r)
	if !ok || !h.isShown(r) {
		http.NotFound(w, r)
		return
	}
	data, err := h.tiles.Read(r.PathValue("map"), tile.Pos{X: x, Z: z})
	sendStored(w, r, data, err)
}

func (h *handler) serveRelief(w http.ResponseWriter, r *http.Request) {
	x, z, ok := position(r)
	level, err := strconv.Atoi(r.PathValue("level"))
	if !ok || err != nil || level < 0 || level > relief.MaxLevel || !h.isShown(r) {
		http.NotFound(w, r)
		return
	}
	data, err := h.reliefs.Read(r.PathValue("map"), relief.Pos{Level: level, X: x, Z: z})
	sendStored(w, r, data, err)
}

// isShown returns whether visitors can see the map in a request. A map that's been taken out of the
// connector's config can't be, though its files are still there.
func (h *handler) isShown(r *http.Request) bool {
	shown, err := h.maps.Has(r.PathValue("map"))
	if err != nil {
		slog.ErrorContext(r.Context(), "couldn't read the list of maps", "error", err)
	}
	return shown
}

// sendStored sends a tile or relief as it was read, or the status for the error from reading it
func sendStored(w http.ResponseWriter, r *http.Request, data []byte, err error) {
	// Browsers keep them, but check each time that they haven't changed
	w.Header().Set("Cache-Control", "no-cache")

	switch {
	case errors.Is(err, tile.ErrMapID):
		http.NotFound(w, r)
	case errors.Is(err, fs.ErrNotExist):
		// Most of a map's edge hasn't been explored, and browsers log every 404 as an error
		w.WriteHeader(http.StatusNoContent)
	case err != nil:
		replyWithError(w, r, err)
	default:
		sendZipped(w, r, data)
	}
}

// sendZipped sends something that's stored zipped, or only says that it hasn't changed if the
// browser already has it.
func sendZipped(w http.ResponseWriter, r *http.Request, data []byte) {
	// It's a hash of what's stored, so it stays the same if an import stores the same again
	w.Header().Set("ETag", fmt.Sprintf(`"%x"`, sha256.Sum256(data)))
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Encoding", "gzip")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
}

func replyWithError(w http.ResponseWriter, r *http.Request, err error) {
	slog.ErrorContext(r.Context(), "couldn't reply to a visitor", "path", r.URL.Path, "error", err)
	http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
}

func position(r *http.Request) (x, z int, ok bool) {
	x, xErr := strconv.Atoi(r.PathValue("x"))
	z, zErr := strconv.Atoi(r.PathValue("z"))
	return x, z, xErr == nil && zErr == nil
}
