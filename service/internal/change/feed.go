// Package change keeps when a world's tiles and reliefs last changed, and tells pages as they do.
package change

import (
	"cmp"
	"slices"
	"sync"
	"time"
)

const (
	// listenerBuffer is how many changes a listener can fall behind by before it's dropped
	listenerBuffer = 64
	// storedSlack is how much earlier than a page's last change a stored one can be and still be
	// sent, for changes from before the service started. A change's file is written a moment before
	// it's told of, so its time on disk is a little earlier.
	storedSlack = time.Minute
)

// Kind is what's changed.
type Kind string

const (
	// Tiles is for tiles that have changed.
	Tiles Kind = "tiles"
	// Reliefs is for reliefs that have changed.
	Reliefs Kind = "reliefs"
)

// Pos is where a tile or relief is on its map, in tiles or reliefs of its level.
type Pos struct {
	X, Z int
}

// Spot is where a tile or relief is.
type Spot struct {
	Kind  Kind
	MapID string
	// Level is a relief's level, or 0 for a tile.
	Level int
	Pos   Pos
}

// Change is some of a map's tiles, or some of its reliefs on one level, that have changed.
type Change struct {
	// Time is when they last changed, in milliseconds since 1970, by the service's clock. It's
	// unique for each change that's published, and they go up in the order they're published.
	Time      int64
	Kind      Kind
	MapID     string
	Level     int
	Positions []Pos
}

// StoredTimes returns when each tile and relief that's stored was last written, in milliseconds
// since 1970.
type StoredTimes func() (map[Spot]int64, error)

// Feed keeps when a world's tiles and reliefs have changed while the service has been running, and
// tells listeners as they do. Times from before it started are read from what's stored, but only
// when they're asked for, as that has to look through every file.
type Feed struct {
	now       func() time.Time
	startedAt int64
	stored    StoredTimes

	// Held while the stored times are read, which are kept once they have been
	storedMu    sync.Mutex
	storedTimes map[Spot]int64

	// Held while changes are published, or read
	mu        sync.Mutex
	latest    int64
	recent    map[Spot]int64
	listeners map[*Listener]bool
	closed    bool
}

// NewFeed returns a feed of changes from now on, which gets the times of what was stored before
// it from stored.
func NewFeed(stored StoredTimes) *Feed {
	now := time.Now
	return &Feed{
		now:       now,
		startedAt: now().UnixMilli(),
		stored:    stored,
		recent:    map[Spot]int64{},
		listeners: map[*Listener]bool{},
	}
}

// Listener is told about each change that's published, until it's closed, or falls too far behind.
type Listener struct {
	feed *Feed
	// C has each change. It's closed when the listener's dropped for falling behind, or when the
	// feed closes.
	C       <-chan Change
	changes chan Change
}

// Close stops the listener being told about changes.
func (l *Listener) Close() {
	l.feed.mu.Lock()
	defer l.feed.mu.Unlock()
	l.feed.drop(l)
}

// Listen returns a listener for the changes published from now on, with the time of the latest
// change before it, or when the feed started if there's been none.
func (f *Feed) Listen() (*Listener, int64) {
	f.mu.Lock()
	defer f.mu.Unlock()

	changes := make(chan Change, listenerBuffer)
	listener := &Listener{feed: f, C: changes, changes: changes}
	if f.closed {
		close(changes)
	} else {
		f.listeners[listener] = true
	}
	return listener, max(f.latest, f.startedAt)
}

// Publish says that some tiles or reliefs have changed, and tells every listener.
func (f *Feed) Publish(kind Kind, mapID string, level int, positions []Pos) {
	if len(positions) == 0 {
		return
	}

	f.mu.Lock()
	defer f.mu.Unlock()

	// Two changes in the same millisecond still have times of their own, and they're all after the
	// time that listeners are given before the first
	f.latest = max(f.now().UnixMilli(), f.latest+1, f.startedAt+1)
	for _, pos := range positions {
		f.recent[Spot{Kind: kind, MapID: mapID, Level: level, Pos: pos}] = f.latest
	}

	change := Change{Time: f.latest, Kind: kind, MapID: mapID, Level: level, Positions: positions}
	for listener := range f.listeners {
		select {
		case listener.changes <- change:
		default:
			// It can catch up once it listens again
			f.drop(listener)
		}
	}
}

// Since returns what's changed after a time, in milliseconds since 1970, with each map's tiles and
// each level of its reliefs together, from the oldest. Some from a little earlier are included too
// if it's before the feed started. Each change has a time of its own, so a page that's heard of a
// change only misses those after its time.
func (f *Feed) Since(time int64) ([]Change, error) {
	f.mu.Lock()
	recent := make(map[Spot]int64, len(f.recent))
	for spot, at := range f.recent {
		if at > time {
			recent[spot] = at
		}
	}
	f.mu.Unlock()

	if time < f.startedAt {
		stored, err := f.readStored()
		if err != nil {
			return nil, err
		}
		for spot, at := range stored {
			if _, ok := recent[spot]; !ok && at >= time-storedSlack.Milliseconds() {
				recent[spot] = at
			}
		}
	}
	return grouped(recent), nil
}

// readStored returns when what was stored before the feed started was last written, reading it the
// first time, or if it failed before
func (f *Feed) readStored() (map[Spot]int64, error) {
	f.storedMu.Lock()
	defer f.storedMu.Unlock()
	if f.storedTimes != nil {
		return f.storedTimes, nil
	}
	times, err := f.stored()
	if err != nil {
		return nil, err
	}
	f.storedTimes = times
	if f.storedTimes == nil {
		f.storedTimes = map[Spot]int64{}
	}
	return f.storedTimes, nil
}

// Close drops every listener, and any that listen afterwards.
func (f *Feed) Close() {
	f.mu.Lock()
	defer f.mu.Unlock()

	f.closed = true
	for listener := range f.listeners {
		f.drop(listener)
	}
}

// drop stops telling a listener about changes, if it's still being told. f.mu must be held.
func (f *Feed) drop(listener *Listener) {
	if f.listeners[listener] {
		delete(f.listeners, listener)
		close(listener.changes)
	}
}

// grouped returns the changes to each level of each map's tiles or reliefs, each at the time of the
// latest, from the oldest
func grouped(times map[Spot]int64) []Change {
	type group struct {
		kind  Kind
		mapID string
		level int
	}
	byGroup := map[group]*Change{}
	for spot, at := range times {
		key := group{kind: spot.Kind, mapID: spot.MapID, level: spot.Level}
		change, ok := byGroup[key]
		if !ok {
			change = &Change{Kind: spot.Kind, MapID: spot.MapID, Level: spot.Level}
			byGroup[key] = change
		}
		change.Time = max(change.Time, at)
		change.Positions = append(change.Positions, spot.Pos)
	}

	changes := make([]Change, 0, len(byGroup))
	for _, change := range byGroup {
		slices.SortFunc(change.Positions, func(a, b Pos) int {
			return cmp.Or(cmp.Compare(a.Z, b.Z), cmp.Compare(a.X, b.X))
		})
		changes = append(changes, *change)
	}
	slices.SortFunc(changes, func(a, b Change) int {
		return cmp.Or(
			cmp.Compare(a.Time, b.Time),
			cmp.Compare(a.Kind, b.Kind),
			cmp.Compare(a.MapID, b.MapID),
			cmp.Compare(a.Level, b.Level),
		)
	})
	return changes
}
