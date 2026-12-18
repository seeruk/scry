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

	"github.com/seeruk/scry/service/internal/face"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/seeruk/scry/service/internal/world"
)

type handler struct {
	worlds *world.List
}

// NewHandler returns a handler for visitors' requests. Only the worlds in worlds, and the maps in
// their lists, can be seen, and the page has the files that Vite built.
func NewHandler(worlds *world.List, page fs.FS) http.Handler {
	h := &handler{worlds: worlds}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", servePage(page))
	mux.HandleFunc("GET /assets/", serveAssets(page))
	mux.HandleFunc("GET /worlds", h.serveWorlds)
	mux.HandleFunc("GET /worlds/{world}/asset-pack", h.inWorld(serveAssetPack))
	mux.HandleFunc("GET /worlds/{world}/biomes", h.inWorld(serveBiomes))
	mux.HandleFunc("GET /worlds/{world}/events", h.inWorld(serveEvents))
	mux.HandleFunc("GET /worlds/{world}/faces/{face}", h.inWorld(serveFace))
	mux.HandleFunc("GET /worlds/{world}/maps/{map}/tiles/{x}/{z}", h.inWorld(serveTile))
	mux.HandleFunc("GET /worlds/{world}/maps/{map}/reliefs/{level}/{x}/{z}", h.inWorld(serveRelief))
	return mux
}

// inWorld returns a handler that passes each request to next, with the world that it's for, or
// replies with 404 if there isn't one.
func (h *handler) inWorld(next func(w http.ResponseWriter, r *http.Request, shown *world.World)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		shown, ok := h.worlds.Get(r.PathValue("world"))
		if !ok {
			http.NotFound(w, r)
			return
		}
		next(w, r, shown)
	}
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

func serveAssetPack(w http.ResponseWriter, r *http.Request, shown *world.World) {
	file, err := shown.Looks.OpenAssetPack()
	sendFile(w, r, file, err, "application/zip")
}

func serveBiomes(w http.ResponseWriter, r *http.Request, shown *world.World) {
	file, err := shown.Looks.OpenBiomes()
	sendFile(w, r, file, err, "application/json")
}

// sendFile sends a file as it was opened, or 404 if it's not there
func sendFile(w http.ResponseWriter, r *http.Request, file *os.File, err error, contentType string) {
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

// serveFace sends a player's face, fetching their skin first if it hasn't been yet, and it's of a
// player in the latest status
func serveFace(w http.ResponseWriter, r *http.Request, shown *world.World) {
	key := r.PathValue("face")
	data, err := shown.Faces.Read(key)
	if errors.Is(err, fs.ErrNotExist) && shown.Status.HasSkin(key) {
		data, err = shown.Faces.Fetch(r.Context(), key)
	}
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, face.ErrNotSkin) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		replyWithError(w, r, err)
		return
	}
	// A skin's face never changes, and default skins only change with the asset pack
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("Content-Type", "image/png")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
}

// listedWorld is a world as visitors see it
type listedWorld struct {
	ID       string        `json:"id"`
	Name     string        `json:"name"`
	Archived bool          `json:"archived"`
	Maps     []maplist.Map `json:"maps"`
}

func (h *handler) serveWorlds(w http.ResponseWriter, r *http.Request) {
	listed := make([]listedWorld, 0, len(h.worlds.All()))
	for _, each := range h.worlds.All() {
		maps, err := each.Maps.List()
		if err != nil {
			replyWithError(w, r, err)
			return
		}
		listed = append(listed, listedWorld{ID: each.ID, Name: each.Name, Archived: each.Archived, Maps: maps})
	}
	// Each connector sends its list when its server starts, so it can change at any time
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Type", "application/json")
	// Encoding plain fields can't fail, and a failed write can't be replied to
	_ = json.NewEncoder(w).Encode(struct {
		Worlds []listedWorld `json:"worlds"`
	}{listed})
}

func serveTile(w http.ResponseWriter, r *http.Request, shown *world.World) {
	x, z, ok := position(r)
	if !ok || !isShown(r, shown) {
		http.NotFound(w, r)
		return
	}
	data, err := shown.Tiles.Read(r.PathValue("map"), tile.Pos{X: x, Z: z})
	sendStored(w, r, data, err)
}

func serveRelief(w http.ResponseWriter, r *http.Request, shown *world.World) {
	x, z, ok := position(r)
	level, err := strconv.Atoi(r.PathValue("level"))
	if !ok || err != nil || level < 0 || level > relief.MaxLevel || !isShown(r, shown) {
		http.NotFound(w, r)
		return
	}
	data, err := shown.Reliefs.Read(r.PathValue("map"), relief.Pos{Level: level, X: x, Z: z})
	sendStored(w, r, data, err)
}

// isShown returns whether visitors can see the map in a request, in a world. A map that's been
// taken out of its connector's config can't be, though its files are still there.
func isShown(r *http.Request, in *world.World) bool {
	shown, err := in.Maps.Has(r.PathValue("map"))
	if err != nil {
		slog.ErrorContext(r.Context(), "couldn't read the list of maps", "world", in.ID, "error", err)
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
