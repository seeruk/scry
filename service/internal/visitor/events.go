package visitor

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/seeruk/scry/service/internal/change"
	"github.com/seeruk/scry/service/internal/world"
)

const (
	// keepAliveEvery is how often something's sent while nothing's changed, so that proxies don't
	// close the stream for being idle
	keepAliveEvery = 30 * time.Second
	// reconnectAfter is how long browsers wait to reconnect if the stream's closed, in milliseconds
	reconnectAfter = 3000
)

// changedEvent is what an event says has changed, which is some of a map's tiles, or some of its
// reliefs on one level
type changedEvent struct {
	MapID     string   `json:"map"`
	Level     int      `json:"level,omitempty"`
	Positions [][2]int `json:"positions"`
}

// serveEvents sends server-sent events as a world's tiles, reliefs, status, banners, and layers
// change, for as long as the page keeps the stream open. A page that's reconnecting says when it
// last heard of a change, with the Last-Event-ID header or a since parameter, and is told about
// everything that's changed since then first. A ready event comes once it's caught up, with the
// time of the latest change as its ID, and each change after that has its time as its ID. The
// status comes after the ready event, and whenever it changes, with no ID. A banners event, with
// no ID and `{}` as its data, comes whenever any of the world's banners change, if they're shown,
// and a layers event the same way whenever its layers change, if they're shown.
func serveEvents(w http.ResponseWriter, r *http.Request, shown *world.World) {
	// Nothing changes in an archived world
	if shown.Archived {
		http.NotFound(w, r)
		return
	}
	since, hasSince, err := sinceOf(r)
	if err != nil {
		http.Error(w, "The time to catch up from should be in milliseconds", http.StatusBadRequest)
		return
	}

	listener, latest := shown.Changes.Listen()
	defer listener.Close()
	statusChanged, stopListening := shown.Status.Listen()
	defer stopListening()
	bannersChanged, stopListeningToBanners := shownBannersChanged(shown)
	defer stopListeningToBanners()
	layersChanged, stopListeningToLayers := shownLayersChanged(shown)
	defer stopListeningToLayers()
	var missed []change.Change
	if hasSince {
		if missed, err = shown.Changes.Since(since); err != nil {
			replyWithError(w, r, err)
			return
		}
	}

	controller := http.NewResponseController(w)
	// The stream's open for as long as the page wants it, which is longer than other requests take
	err = errors.Join(controller.SetReadDeadline(time.Time{}), controller.SetWriteDeadline(time.Time{}))
	if err != nil {
		replyWithError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	// Stops nginx from holding events back until it has more
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	err = sendCaughtUp(w, r, shown, missed, latest)
	if err == nil {
		err = sendStatus(w, shown)
	}
	keepAlive := time.NewTicker(keepAliveEvery)
	defer keepAlive.Stop()
	for err == nil {
		if err = controller.Flush(); err != nil {
			break
		}
		select {
		case <-r.Context().Done():
			return
		case <-keepAlive.C:
			_, err = io.WriteString(w, ": nothing's changed\n\n")
		case <-statusChanged:
			err = sendStatus(w, shown)
		case <-bannersChanged:
			_, err = io.WriteString(w, "event: banners\ndata: {}\n\n")
		case <-layersChanged:
			_, err = io.WriteString(w, "event: layers\ndata: {}\n\n")
		case changed, open := <-listener.C:
			if !open {
				// It's fallen behind, or the service is stopping, so the page reconnects and catches up
				return
			}
			err = sendChange(w, r, shown, changed, true)
		}
	}
	slog.DebugContext(r.Context(), "stopped sending events", "world", shown.ID, "error", err)
}

// shownBannersChanged returns a channel that's sent to when a world's banners change, which never
// is if they aren't shown, and a function that stops it
func shownBannersChanged(shown *world.World) (<-chan struct{}, func()) {
	if !shown.ShowsBanners {
		return nil, func() {}
	}
	return shown.Banners.Listen()
}

// shownLayersChanged returns a channel that's sent to when a world's layers change, which never is
// if they aren't shown, and a function that stops it
func shownLayersChanged(shown *world.World) (<-chan struct{}, func()) {
	if !shown.ShowsLayers {
		return nil, func() {}
	}
	return shown.Layers.Listen()
}

// sinceOf returns the time a page last heard of a change, if it says
func sinceOf(r *http.Request) (int64, bool, error) {
	since := r.Header.Get("Last-Event-ID")
	if since == "" {
		since = r.URL.Query().Get("since")
	}
	if since == "" {
		return 0, false, nil
	}
	time, err := strconv.ParseInt(since, 10, 64)
	return time, true, err
}

// sendStatus sends a world's status as it is now
func sendStatus(w io.Writer, shown *world.World) error {
	// Encoding plain fields can't fail
	data, _ := json.Marshal(shown.Status.Status())
	_, err := fmt.Fprintf(w, "event: status\ndata: %s\n\n", data)
	return err
}

// sendCaughtUp sends the changes that a page missed, then says that it's caught up, as of the time
// of the latest change
func sendCaughtUp(w io.Writer, r *http.Request, shown *world.World, missed []change.Change, latest int64) error {
	if _, err := fmt.Fprintf(w, "retry: %d\n\n", reconnectAfter); err != nil {
		return err
	}
	// They have no IDs, as each is a group of changes with the latest's time, so one can have changes
	// from before the time of a group that's sent earlier
	for _, changed := range missed {
		if err := sendChange(w, r, shown, changed, false); err != nil {
			return err
		}
	}
	_, err := fmt.Fprintf(w, "event: ready\nid: %d\ndata: {}\n\n", latest)
	return err
}

// sendChange sends an event for a change, with its time as its ID if withID, unless it's to a map
// that visitors can't see
func sendChange(w io.Writer, r *http.Request, shown *world.World, changed change.Change, withID bool) error {
	if visible, err := shown.Maps.Has(changed.MapID); err != nil || !visible {
		if err != nil {
			slog.ErrorContext(r.Context(), "couldn't read the list of maps", "world", shown.ID, "error", err)
		}
		return nil
	}

	positions := make([][2]int, 0, len(changed.Positions))
	for _, pos := range changed.Positions {
		positions = append(positions, [2]int{pos.X, pos.Z})
	}
	// Encoding plain fields can't fail
	data, _ := json.Marshal(changedEvent{MapID: changed.MapID, Level: changed.Level, Positions: positions})
	id := ""
	if withID {
		id = fmt.Sprintf("id: %d\n", changed.Time)
	}
	_, err := fmt.Fprintf(w, "event: %s\n%sdata: %s\n\n", changed.Kind, id, data)
	return err
}
