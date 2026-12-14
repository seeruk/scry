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
	"os"
	"strconv"
	"time"

	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/tile"
)

type handler struct {
	tiles *tile.Store
}

// NewHandler returns a handler for visitors' requests. The page has the files that Vite built.
func NewHandler(tiles *tile.Store, looks *looks.Store, page fs.FS) http.Handler {
	h := &handler{tiles: tiles}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", servePage(page))
	mux.HandleFunc("GET /assets/", serveAssets(page))
	mux.HandleFunc("GET /asset-pack", serveFile(looks.OpenAssetPack, "application/zip"))
	mux.HandleFunc("GET /biomes", serveFile(looks.OpenBiomes, "application/json"))
	mux.HandleFunc("GET /maps/{map}/tiles/{x}/{z}", h.serveTile)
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
		replyWithError(w, r, err)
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

func replyWithError(w http.ResponseWriter, r *http.Request, err error) {
	slog.ErrorContext(r.Context(), "couldn't reply to a visitor", "path", r.URL.Path, "error", err)
	http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
}

func tilePos(r *http.Request) (tile.Pos, bool) {
	x, xErr := strconv.Atoi(r.PathValue("x"))
	z, zErr := strconv.Atoi(r.PathValue("z"))
	return tile.Pos{X: x, Z: z}, xErr == nil && zErr == nil
}
