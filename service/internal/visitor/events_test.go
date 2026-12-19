package visitor

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/seeruk/scry/service/internal/change"
	"github.com/shoenig/test/must"
)

func TestHandler_events(t *testing.T) {
	t.Run("should send changes as they happen, once it's ready", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		events, ready := openReadyEvents(t, handler)

		one.Changes.Publish(change.Tiles, "overworld", 0, []change.Pos{{X: 1, Z: -2}})
		tiles := events.next(t)

		must.Eq(t, "ready", ready.name)
		must.Eq(t, "tiles", tiles.name)
		must.Eq(t, `{"map":"overworld","positions":[[1,-2]]}`, tiles.data)
		must.Greater(t, ready.time(t), tiles.time(t))
	})

	t.Run("should send what's changed since the page last heard first", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		one.Changes.Publish(change.Tiles, "overworld", 0, []change.Pos{{X: 0, Z: 0}})
		_, ready := openReadyEvents(t, handler)
		one.Changes.Publish(change.Reliefs, "overworld", 2, []change.Pos{{X: 3, Z: 4}})

		events := openEvents(t, handler, ready.id)

		reliefs := events.next(t)
		must.Eq(t, "reliefs", reliefs.name)
		must.Eq(t, `{"map":"overworld","level":2,"positions":[[3,4]]}`, reliefs.data)
		must.Eq(t, "", reliefs.id)
		must.Eq(t, "ready", events.next(t).name)
		must.Eq(t, "status", events.next(t).name)
	})

	t.Run("should send the status once it's ready, and whenever it changes", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		events := openEvents(t, handler, "")
		events.next(t)

		offline := events.next(t)
		must.NoError(t, one.Status.Replace([]byte(`{"format":1,"running":true,"players":[]}`)))
		online := events.next(t)

		must.Eq(t, "status", offline.name)
		must.Eq(t, `{"online":false,"clocks":[]}`, offline.data)
		must.Eq(t, `{"online":true,"clocks":[],"players":[]}`, online.data)
		must.Eq(t, "", online.id)
	})

	t.Run("should say whenever banners change", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		events, _ := openReadyEvents(t, handler)

		storeBanner(t, one, "overworld", "Home")
		banners := events.next(t)

		must.Eq(t, "banners", banners.name)
		must.Eq(t, "", banners.id)
	})

	t.Run("should say whenever layers change", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		events, _ := openReadyEvents(t, handler)

		must.NoError(t, one.Layers.Replace([]byte(zones)))
		layers := events.next(t)

		must.Eq(t, "layers", layers.name)
		must.Eq(t, "{}", layers.data)
		must.Eq(t, "", layers.id)
	})

	t.Run("should leave out maps that visitors can't see", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		events, _ := openReadyEvents(t, handler)

		one.Changes.Publish(change.Tiles, "hidden", 0, []change.Pos{{X: 0, Z: 0}})
		one.Changes.Publish(change.Tiles, "overworld", 0, []change.Pos{{X: 5, Z: 5}})

		must.Eq(t, `{"map":"overworld","positions":[[5,5]]}`, events.next(t).data)
	})

	t.Run("should have nothing for archived worlds", func(t *testing.T) {
		handler, _, _ := newHandler(t)

		must.Eq(t, http.StatusNotFound, get(handler, "/worlds/old/events", "").Code)
	})

	t.Run("should refuse a time that isn't a number", func(t *testing.T) {
		handler, _, _ := newHandler(t)

		must.Eq(t, http.StatusBadRequest, get(handler, "/worlds/one/events?since=yesterday", "").Code)
	})
}

// event is a server-sent event
type event struct {
	name, id, data string
}

// eventStream reads the events that a page would be sent
type eventStream struct {
	lines *bufio.Scanner
}

// openEvents opens a stream of world one's events, as a page would, which is closed once the test
// is over
func openEvents(t *testing.T, handler http.Handler, lastEventID string) *eventStream {
	t.Helper()

	server := httptest.NewServer(handler)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	t.Cleanup(func() {
		cancel()
		server.Close()
	})
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, server.URL+"/worlds/one/events", nil)
	must.NoError(t, err)
	if lastEventID != "" {
		request.Header.Set("Last-Event-ID", lastEventID)
	}
	reply, err := server.Client().Do(request)
	must.NoError(t, err)
	t.Cleanup(func() { _ = reply.Body.Close() })
	must.Eq(t, http.StatusOK, reply.StatusCode)
	must.Eq(t, "text/event-stream", reply.Header.Get("Content-Type"))
	return &eventStream{lines: bufio.NewScanner(reply.Body)}
}

// openReadyEvents opens a stream of world one's events, and reads it up to the status after it's
// ready, returning the ready event
func openReadyEvents(t *testing.T, handler http.Handler) (*eventStream, event) {
	t.Helper()

	events := openEvents(t, handler, "")
	ready := events.next(t)
	must.Eq(t, "ready", ready.name)
	must.Eq(t, "status", events.next(t).name)
	return events, ready
}

// next returns the next event, skipping anything that isn't one
func (s *eventStream) next(t *testing.T) event {
	t.Helper()

	var each event
	for s.lines.Scan() {
		line := s.lines.Text()
		field, value, _ := strings.Cut(line, ": ")
		switch {
		case line == "" && each.name != "":
			return each
		case field == "event":
			each.name = value
		case field == "id":
			each.id = value
		case field == "data":
			each.data = value
		}
	}
	t.Fatalf("the stream ended: %v", s.lines.Err())
	return event{}
}

func (e event) time(t *testing.T) int64 {
	t.Helper()

	time, err := strconv.ParseInt(e.id, 10, 64)
	must.NoError(t, err)
	return time
}
