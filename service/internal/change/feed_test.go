package change

import (
	"errors"
	"testing"
	"time"

	"github.com/shoenig/test/must"
)

// started is when the feeds in these tests start, in milliseconds since 1970
const started = 1_800_000_000_000

func newTestFeed(stored map[Spot]int64) *Feed {
	feed := NewFeed(func() (map[Spot]int64, error) { return stored, nil })
	feed.startedAt = started
	feed.now = func() time.Time { return time.UnixMilli(started) }
	return feed
}

func TestFeed_Publish(t *testing.T) {
	t.Run("should tell listeners what's changed", func(t *testing.T) {
		feed := newTestFeed(nil)
		listener, latest := feed.Listen()
		defer listener.Close()

		feed.Publish(Tiles, "overworld", 0, []Pos{{X: 1, Z: 2}})

		must.Eq(t, started, latest)
		must.Eq(t, Change{Time: started + 1, Kind: Tiles, MapID: "overworld", Positions: []Pos{{X: 1, Z: 2}}}, <-listener.C)
	})

	t.Run("should give changes in the same millisecond times of their own", func(t *testing.T) {
		feed := newTestFeed(nil)
		listener, _ := feed.Listen()
		defer listener.Close()

		feed.Publish(Tiles, "overworld", 0, []Pos{{X: 1, Z: 2}})
		feed.Publish(Reliefs, "overworld", 3, []Pos{{X: 0, Z: 0}})

		must.Eq(t, started+1, (<-listener.C).Time)
		must.Eq(t, started+2, (<-listener.C).Time)
	})

	t.Run("should drop a listener that falls too far behind", func(t *testing.T) {
		feed := newTestFeed(nil)
		listener, _ := feed.Listen()

		for range listenerBuffer + 1 {
			feed.Publish(Tiles, "overworld", 0, []Pos{{X: 1, Z: 2}})
		}

		count := 0
		for range listener.C {
			count++
		}
		must.Eq(t, listenerBuffer, count)
	})

	t.Run("should stop telling listeners once it's closed", func(t *testing.T) {
		feed := newTestFeed(nil)
		before, _ := feed.Listen()

		feed.Close()
		after, _ := feed.Listen()

		_, open := <-before.C
		must.False(t, open)
		_, open = <-after.C
		must.False(t, open)
	})
}

func TestFeed_Since(t *testing.T) {
	t.Run("should give what's changed since a time, with each map's tiles together", func(t *testing.T) {
		feed := newTestFeed(nil)
		feed.Publish(Tiles, "overworld", 0, []Pos{{X: 1, Z: 2}})
		feed.Publish(Tiles, "overworld", 0, []Pos{{X: 3, Z: 2}})
		feed.Publish(Reliefs, "overworld", 1, []Pos{{X: 0, Z: 1}})

		changes, err := feed.Since(started + 1)

		must.NoError(t, err)
		must.Eq(t, []Change{
			{Time: started + 2, Kind: Tiles, MapID: "overworld", Positions: []Pos{{X: 3, Z: 2}}},
			{Time: started + 3, Kind: Reliefs, MapID: "overworld", Level: 1, Positions: []Pos{{X: 0, Z: 1}}},
		}, changes)
	})

	t.Run("should give stored changes from before it started, and a little earlier", func(t *testing.T) {
		feed := newTestFeed(map[Spot]int64{
			{Kind: Tiles, MapID: "overworld", Pos: Pos{X: 0, Z: 0}}: started - 2*storedSlack.Milliseconds(),
			{Kind: Tiles, MapID: "overworld", Pos: Pos{X: 1, Z: 0}}: started - 2000,
			{Kind: Tiles, MapID: "overworld", Pos: Pos{X: 2, Z: 0}}: started - 500,
		})
		feed.Publish(Tiles, "overworld", 0, []Pos{{X: 2, Z: 0}})

		changes, err := feed.Since(started - 1000)

		must.NoError(t, err)
		must.Eq(t, []Change{
			{Time: started + 1, Kind: Tiles, MapID: "overworld", Positions: []Pos{{X: 1, Z: 0}, {X: 2, Z: 0}}},
		}, changes)
	})

	t.Run("should only look at what's stored for times before it started", func(t *testing.T) {
		feed := NewFeed(func() (map[Spot]int64, error) { return nil, errors.New("shouldn't be read") })

		changes, err := feed.Since(time.Now().UnixMilli() + 1000)

		must.NoError(t, err)
		must.SliceEmpty(t, changes)
	})

	t.Run("should read what's stored again if it failed", func(t *testing.T) {
		failed := false
		feed := NewFeed(func() (map[Spot]int64, error) {
			if !failed {
				failed = true
				return nil, errors.New("couldn't read it")
			}
			return map[Spot]int64{{Kind: Tiles, MapID: "overworld"}: started}, nil
		})
		feed.startedAt = started

		_, first := feed.Since(started - 1)
		changes, again := feed.Since(started - 1)

		must.Error(t, first)
		must.NoError(t, again)
		must.Len(t, 1, changes)
	})
}
