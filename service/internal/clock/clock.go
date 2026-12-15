// Package clock keeps the times on the server's clocks, which the connector sends.
package clock

import (
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"time"
)

// ErrDamaged is returned for times that aren't any at all.
var ErrDamaged = errors.New("not the times on clocks")

// Time is the time on one of the server's clocks.
type Time struct {
	// ID identifies the clock, e.g. "minecraft:overworld".
	ID string `json:"id"`
	// Ticks is how many ticks the clock has been going for.
	Ticks float64 `json:"ticks"`
	// TicksPerSecond is how fast the clock's going, which is 0 when it's stopped.
	TicksPerSecond float64 `json:"ticks_per_second"`
}

// Store keeps the times on the server's clocks in memory, as the connector sends them again when
// the service starts.
type Store struct {
	now func() time.Time

	// Held while the times are read or changed
	mu sync.Mutex
	// times is what the connector last sent, at sentAt
	times  []Time
	sentAt time.Time
}

// NewStore returns a store with no times in it.
func NewStore() *Store {
	return &Store{now: time.Now}
}

// Times returns the time on each clock now, worked out from what the connector last sent. There
// are none until it sends them.
func (s *Store) Times() []Time {
	s.mu.Lock()
	defer s.mu.Unlock()

	seconds := s.now().Sub(s.sentAt).Seconds()
	times := make([]Time, len(s.times))
	for i, t := range s.times {
		times[i] = Time{ID: t.ID, Ticks: t.Ticks + t.TicksPerSecond*seconds, TicksPerSecond: t.TicksPerSecond}
	}
	return times
}

// Replace stores the times that the connector sends, replacing the ones that were there. It
// returns ErrDamaged if they aren't times on clocks.
func (s *Store) Replace(data []byte) error {
	var sent struct {
		Clocks []Time `json:"clocks"`
	}
	if err := json.Unmarshal(data, &sent); err != nil {
		return fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	for _, t := range sent.Clocks {
		if t.ID == "" || t.TicksPerSecond < 0 {
			return fmt.Errorf("%w: %q has no ID, or goes backwards", ErrDamaged, t.ID)
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.times = sent.Clocks
	s.sentAt = s.now()
	return nil
}
