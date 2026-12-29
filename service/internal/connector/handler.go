// Package connector receives what the connector sends.
package connector

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"maps"
	"net/http"
	"path"
	"strings"

	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/layer"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/status"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/seeruk/scry/service/internal/world"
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
	// A status is about 300 bytes for each player who's on
	maxStatusSize = 1 << 20
	// Layers are tens of KB for a server's zones or claims
	maxLayersSize = 1 << 20
	// retryAfter is how many seconds a connector's told to wait after sending too often
	retryAfter = "1"
)

// formats has the newest version that this service reads of each format that connectors send, by
// the names that connectors know them by
var formats = map[string]int{
	"maps":       maplist.Format,
	"chunks":     chunk.Version,
	"asset_pack": looks.AssetPackFormat,
	"biomes":     looks.BiomesFormat,
	"status":     status.Format,
	"layers":     layer.Format,
}

type handler struct {
	worlds *world.List
}

// NewHandler returns a handler for connectors' requests, all under /connector/, for the worlds in
// worlds. Requests for a world that isn't there, or is archived, or without its key, are refused.
// What's stored has its reliefs built again by the world's relief builder.
func NewHandler(worlds *world.List) http.Handler {
	h := &handler{worlds: worlds}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /connector/formats", serveFormats)
	mux.HandleFunc("PUT /connector/worlds/{world}/maps", h.receive("list of maps", maxMapsSize, storeMaps))
	mux.HandleFunc("POST /connector/worlds/{world}/maps/{map}/chunks",
		h.receive("chunks", maxChunksSize, storeChunks))
	mux.HandleFunc("HEAD /connector/worlds/{world}/asset-pack", h.fromWorld(describeAssetPack))
	mux.HandleFunc("PUT /connector/worlds/{world}/asset-pack",
		h.receive("asset pack", maxAssetPackSize, storeAssetPack))
	mux.HandleFunc("PUT /connector/worlds/{world}/biomes", h.receive("biomes", maxBiomesSize, storeBiomes))
	mux.HandleFunc("PUT /connector/worlds/{world}/status", h.receive("status", maxStatusSize, storeStatus))
	mux.HandleFunc("PUT /connector/worlds/{world}/layers", h.receive("layers", maxLayersSize, storeLayers))
	return mux
}

// Formats returns a copy of the newest version that this service reads of each format that
// connectors send, by the names that connectors know them by.
func Formats() map[string]int {
	return maps.Clone(formats)
}

// serveFormats replies with the newest version of each format that this service reads
func serveFormats(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	// A map of numbers can't fail to be written
	_ = json.NewEncoder(w).Encode(formats)
}

// fromWorld returns a handler that passes each request to next, with the world it's from, unless
// it's refused.
func (h *handler) fromWorld(next func(w http.ResponseWriter, r *http.Request, from *world.World)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from, ok := h.allowedWorld(r)
		if !ok {
			w.Header().Set("WWW-Authenticate", "Bearer")
			http.Error(w, "wrong key", http.StatusUnauthorized)
			return
		}
		next(w, r, from)
	}
}

// allowedWorld returns the world that a request is from, and whether it's allowed to send for it,
// logging why if it isn't
func (h *handler) allowedWorld(r *http.Request) (*world.World, bool) {
	id := r.PathValue("world")
	from, ok := h.worlds.Get(id)
	switch {
	case !ok:
		slog.DebugContext(r.Context(), "refused a request for a world that isn't in the config",
			"world", id, "from", r.RemoteAddr)
	case from.Archived:
		// Only its own server would still be sending, so its owner needs to know
		slog.WarnContext(r.Context(), "refused a request for an archived world. "+
			"Take archived off it in the config to import it again", "world", id, "from", r.RemoteAddr)
	case !hasKey(r, from.Key):
		slog.DebugContext(r.Context(), "refused a request without the right key", "world", id, "from", r.RemoteAddr)
	default:
		return from, true
	}
	return nil, false
}

// hasKey returns whether a request has a key, and it's the same as key
func hasKey(r *http.Request, key string) bool {
	given, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	// Comparing them normally takes longer the more of the key is right, which gives it away
	return ok && subtle.ConstantTimeCompare([]byte(given), []byte(key)) == 1
}

// receive returns a handler that passes each request's body to store, with the world it's from,
// then replies with the status that store returns, and how long to wait if it's 429, or why if it's
// 415. In the log, the body is called what.
func (h *handler) receive(
	what string, maxSize int64, store func(from *world.World, r *http.Request, body []byte) (int, error),
) http.HandlerFunc {
	return h.fromWorld(func(w http.ResponseWriter, r *http.Request, from *world.World) {
		status, body, err := readBody(w, r, maxSize)
		if err == nil {
			status, err = store(from, r, body)
		}

		if r.Context().Err() != nil {
			slog.DebugContext(r.Context(), "the connector stopped waiting for what it sent to be stored",
				"world", from.ID, "what", what)
			return
		}
		if status == http.StatusTooManyRequests {
			// The connector waits for as long as it's told, so this only comes once in a while
			slog.WarnContext(r.Context(), "refused what the connector sent, as it sends too often",
				"world", from.ID, "what", what)
			w.Header().Set("Retry-After", retryAfter)
			http.Error(w, http.StatusText(status), status)
			return
		}
		if err != nil {
			slog.ErrorContext(r.Context(), "couldn't store what the connector sent",
				"world", from.ID, "what", what, "status", status, "error", err)
			http.Error(w, reply(status, err), status)
			return
		}
		w.WriteHeader(status)
	})
}

// reply returns what to reply with when what the connector sent couldn't be stored, which says why
// if it's in a format that this service doesn't read
func reply(status int, err error) string {
	if status == http.StatusUnsupportedMediaType {
		return err.Error()
	}
	return http.StatusText(status)
}

// unsupportedFormat returns the status and error for something sent in a version of a format that
// this service doesn't read, saying the newest version that it does. The format is its name in
// `formats`.
func unsupportedFormat(err error, format string) (int, error) {
	return http.StatusUnsupportedMediaType,
		fmt.Errorf("%w. This service reads %s up to version %d, so it needs updating", err, format, formats[format])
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

func storeChunks(from *world.World, r *http.Request, body []byte) (int, error) {
	if encoding := r.Header.Get("Content-Encoding"); encoding != "gzip" {
		return http.StatusUnsupportedMediaType, errslog.New("chunks must be sent with gzip", "encoding", encoding)
	}

	message, err := chunk.Unmarshal(body)
	if errors.Is(err, chunk.ErrVersion) {
		return unsupportedFormat(err, "chunks")
	}
	if err != nil {
		return http.StatusBadRequest, err
	}

	mapID := r.PathValue("map")
	shown, _, err := from.Maps.Get(mapID)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	// Banners are kept on their own, so they're left out of tiles
	err = from.Banners.ReplaceChunks(r.Context(), mapID, message)
	if errors.Is(err, tile.ErrMapID) {
		return http.StatusNotFound, err
	}
	if err != nil {
		return http.StatusInternalServerError, err
	}
	leaveOutBanners(message)
	setPassages(message, shown.Kind)

	// Some tiles may have changed even if there's an error
	changed, err := from.Tiles.ReplaceChunks(r.Context(), mapID, message)
	from.PublishChangedTiles(mapID, changed)
	if errors.Is(err, tile.ErrMapID) {
		return http.StatusNotFound, err
	}
	// Even the reliefs of tiles that are the same are built again, so an import puts back any of
	// theirs that are wrong
	from.ReliefBuilder.Outdate(mapID, message.Chunks)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	slog.DebugContext(r.Context(), "stored chunks", "world", from.ID, "map", mapID, "chunks", len(message.Chunks))
	return http.StatusNoContent, nil
}

// leaveOutBanners takes the banners out of each chunk
func leaveOutBanners(message chunk.Message) {
	for i := range message.Chunks {
		message.Chunks[i].Banners = nil
	}
}

// setPassages works out the passages through each chunk's sections on cave maps, replacing any that
// were sent, and leaves them out on any other map, as only cave maps use them
func setPassages(message chunk.Message, kind maplist.Kind) {
	for i, c := range message.Chunks {
		message.Chunks[i].Passages = nil
		if kind == maplist.Cave {
			message.Chunks[i].Passages = c.FindPassages(message.MinY)
		}
	}
}

func storeStatus(from *world.World, _ *http.Request, body []byte) (int, error) {
	err := from.Status.Replace(body)
	if errors.Is(err, status.ErrFormat) {
		return unsupportedFormat(err, "status")
	}
	if errors.Is(err, status.ErrTooSoon) {
		return http.StatusTooManyRequests, err
	}
	if err != nil {
		return http.StatusBadRequest, err
	}
	return http.StatusNoContent, nil
}

func storeLayers(from *world.World, r *http.Request, body []byte) (int, error) {
	err := from.Layers.Replace(body)
	if errors.Is(err, layer.ErrFormat) {
		return unsupportedFormat(err, "layers")
	}
	if errors.Is(err, layer.ErrTooSoon) {
		return http.StatusTooManyRequests, err
	}
	if errors.Is(err, layer.ErrDamaged) {
		return http.StatusBadRequest, err
	}
	if err != nil {
		return http.StatusInternalServerError, err
	}
	slog.DebugContext(r.Context(), "stored layers", "world", from.ID, "bytes", len(body))
	return http.StatusNoContent, nil
}

func storeMaps(from *world.World, r *http.Request, body []byte) (int, error) {
	err := from.Maps.Replace(body)
	if errors.Is(err, maplist.ErrFormat) {
		return unsupportedFormat(err, "maps")
	}
	if errors.Is(err, maplist.ErrDamaged) {
		return http.StatusBadRequest, err
	}
	if err != nil {
		return http.StatusInternalServerError, err
	}
	slog.DebugContext(r.Context(), "stored the list of maps", "world", from.ID, "bytes", len(body))
	warnAboutHiddenMaps(r.Context(), from)
	return http.StatusNoContent, nil
}

// warnAboutHiddenMaps logs a warning for each of a world's maps that's stored, but not in its list,
// as its files are kept in case it's put back.
func warnAboutHiddenMaps(ctx context.Context, from *world.World) {
	stored, err := from.Tiles.Maps()
	if err != nil {
		slog.ErrorContext(ctx, "couldn't list the stored maps", "world", from.ID, "error", err)
		return
	}
	for _, id := range stored {
		shown, err := from.Maps.Has(id)
		if err == nil && !shown {
			slog.WarnContext(ctx, "a map isn't in the connector's config, so visitors can't see it. "+
				"Delete its folder if it isn't needed", "world", from.ID, "map", id,
				"folder", path.Join("worlds", from.ID, "maps", id))
		}
	}
}

func storeAssetPack(from *world.World, r *http.Request, body []byte) (int, error) {
	err := from.Looks.ReplaceAssetPack(body)
	if errors.Is(err, looks.ErrFormat) {
		return unsupportedFormat(err, "asset_pack")
	}
	if err != nil {
		return looksStatus(err), err
	}
	from.ReliefBuilder.CheckLooks()
	slog.InfoContext(r.Context(), "stored a new asset pack", "world", from.ID, "bytes", len(body))
	return http.StatusNoContent, nil
}

func storeBiomes(from *world.World, r *http.Request, body []byte) (int, error) {
	err := from.Looks.ReplaceBiomes(body)
	if errors.Is(err, looks.ErrFormat) {
		return unsupportedFormat(err, "biomes")
	}
	if err != nil {
		return looksStatus(err), err
	}
	from.ReliefBuilder.CheckLooks()
	slog.DebugContext(r.Context(), "stored biomes", "world", from.ID, "bytes", len(body))
	return http.StatusNoContent, nil
}

// looksStatus returns the status to reply with when what maps are drawn with can't be stored, other
// than for a format that this service doesn't read.
func looksStatus(err error) int {
	if errors.Is(err, looks.ErrDamaged) {
		return http.StatusBadRequest
	}
	return http.StatusInternalServerError
}

// describeAssetPack replies with the hash of a world's asset pack, so that its connector can tell
// if it needs to send another.
func describeAssetPack(w http.ResponseWriter, r *http.Request, from *world.World) {
	hash, err := from.Looks.AssetPackHash()
	if errors.Is(err, fs.ErrNotExist) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		slog.ErrorContext(r.Context(), "couldn't read the asset pack", "world", from.ID, "error", err)
		http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
		return
	}
	w.Header().Set("ETag", `"`+hash+`"`)
	w.WriteHeader(http.StatusNoContent)
}
