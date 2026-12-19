// Package status keeps what's live on a world's server, which its connector sends every second.
package status

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"sync"
	"time"
)

// Format is the version of the format that statuses are sent in
const Format = 1

var (
	// ErrFormat is returned for a status in another version of the format.
	ErrFormat = errors.New("unsupported version of the status's format")
	// ErrDamaged is returned for a status that isn't one at all.
	ErrDamaged = errors.New("not a status")
	// ErrTooSoon is returned for a status that came too soon after the last ones.
	ErrTooSoon = errors.New("too soon after the last statuses")
)

const (
	// offlineAfter is how long a world's server can go without sending a status before it's offline
	offlineAfter = 10 * time.Second
	// mostAtOnce is how many statuses can come at once, e.g. after they're held up on the way, and
	// one more is allowed each `refillEvery` after that
	mostAtOnce  = 4
	refillEvery = 250 * time.Millisecond
	// The most that a player's name and stats can have, which is far more than the game's do
	maxNameLength = 64
	maxStats      = 32
	maxStatLength = 32
)

var (
	uuidPattern   = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	colourPattern = regexp.MustCompile(`^#[0-9a-f]{6}$`)
	// The address of a skin on Mojang's texture server, with its hash
	skinPattern = regexp.MustCompile(`^https?://textures\.minecraft\.net/texture/([0-9a-f]{1,128})$`)
)

// Shown is what visitors can see of the players that a world's connector sends.
type Shown struct {
	Players bool
	Stats   bool
}

// Clock is the time on one of the server's clocks.
type Clock struct {
	// ID identifies the clock, e.g. "minecraft:overworld".
	ID string `json:"id"`
	// Ticks is how many ticks the clock has been going for.
	Ticks float64 `json:"ticks"`
	// TicksPerSecond is how fast the clock's going, which is 0 when it's stopped.
	TicksPerSecond float64 `json:"ticks_per_second"`
}

// Place is where a player is.
type Place struct {
	// Dimension is the dimension they're in, e.g. "minecraft:overworld".
	Dimension string `json:"dimension"`
	// X, Y, and Z are where their feet are.
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

// Player is a player who can be shown, as pages see them.
type Player struct {
	// ID is their UUID.
	ID   string `json:"id"`
	Name string `json:"name"`
	// Colour is the colour that the game's locator bar shows them in, e.g. "#33d6b4".
	Colour string `json:"colour"`
	// Face is which face they're drawn with, which is empty if there's none.
	Face string `json:"face,omitempty"`
	// Place is where they are, which is nil if they can't be shown on a map.
	Place *Place `json:"place,omitempty"`
	// Stats is how they're doing, by name, which is nil if it isn't shown.
	Stats map[string]float64 `json:"stats,omitempty"`
}

// Status is what's live on a world's server, as pages see it.
type Status struct {
	// Online is whether the server's running.
	Online bool    `json:"online"`
	Clocks []Clock `json:"clocks"`
	// Players is nil if players aren't shown, or the server's offline.
	Players []Player `json:"players,omitzero"`
}

// sentPlayer is a player as the connector sends them
type sentPlayer struct {
	Player
	// Skin is the address of their skin, which is empty if they have none of their own
	Skin string `json:"skin"`
}

// sentStatus is a status as the connector sends it
type sentStatus struct {
	Format  int     `json:"format"`
	Running bool    `json:"running"`
	Clocks  []Clock `json:"clocks"`
	// Players is nil if the connector doesn't send players
	Players *[]sentPlayer `json:"players"`
}

// Store keeps a world's latest status in memory, as the connector sends it again every second, and
// tells listeners when it changes. The world's offline until the connector sends a status.
type Store struct {
	shown        Shown
	defaultSkins func() int
	now          func() time.Time
	offlineAfter time.Duration

	// Held while the status, or who's listening, is read or changed
	mu sync.Mutex
	// latest is the latest status, with its clocks as they were at `sentAt`
	latest Status
	sentAt time.Time
	// skins has the hashes of the skins of the players shown in the latest status
	skins map[string]bool
	// allowed is how many more statuses are allowed straight away, as of allowedAt
	allowed   float64
	allowedAt time.Time
	// sent counts the statuses that are sent, so a timer can tell if there's been one since it started
	sent      int
	listeners map[chan struct{}]bool
}

// NewStore returns a store for a world's status, which shows what's in shown. A player without a
// skin of their own is drawn with one of the asset pack's default skins, of which there are as many
// as defaultSkins returns.
func NewStore(shown Shown, defaultSkins func() int) *Store {
	return &Store{
		shown:        shown,
		defaultSkins: defaultSkins,
		now:          time.Now,
		offlineAfter: offlineAfter,
		latest:       Status{Clocks: []Clock{}},
		allowed:      mostAtOnce,
		listeners:    map[chan struct{}]bool{},
	}
}

// Status returns the latest status, with each of its clocks moved on to now.
func (s *Store) Status() Status {
	s.mu.Lock()
	defer s.mu.Unlock()

	status := s.latest
	status.Clocks = movedOn(status.Clocks, s.now().Sub(s.sentAt))
	return status
}

// HasSkin returns whether a player shown in the latest status has the skin with a hash.
func (s *Store) HasSkin(hash string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.skins[hash]
}

// Replace stores the status that the connector sends, replacing the latest, and tells listeners. If
// it says the server's stopping, the world's offline straight away. It returns ErrFormat if it's in
// another version of the format, ErrDamaged if it isn't a status, or ErrTooSoon if more have come
// recently than are allowed.
func (s *Store) Replace(data []byte) error {
	var sent sentStatus
	if err := json.Unmarshal(data, &sent); err != nil {
		return fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	if sent.Format != Format {
		return fmt.Errorf("%w: %d", ErrFormat, sent.Format)
	}
	if err := check(sent); err != nil {
		return fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	players := s.shownPlayers(sent.Players)

	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	if !s.allow(now) {
		return ErrTooSoon
	}
	s.sent++
	if !sent.Running {
		s.goOffline(now)
		return nil
	}

	s.latest = Status{Online: true, Clocks: sent.Clocks, Players: players}
	if s.latest.Clocks == nil {
		s.latest.Clocks = []Clock{}
	}
	s.sentAt = now
	s.skins = s.shownSkins(sent.Players)
	sentBefore := s.sent
	time.AfterFunc(s.offlineAfter, func() { s.goOfflineIfQuiet(sentBefore) })
	s.tell()
	return nil
}

// Listen returns a channel that's sent to when the status changes, and a function that stops it.
// Changes that come before the last is received are sent as one, as only the latest status matters.
func (s *Store) Listen() (<-chan struct{}, func()) {
	s.mu.Lock()
	defer s.mu.Unlock()

	changed := make(chan struct{}, 1)
	s.listeners[changed] = true
	return changed, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.listeners, changed)
	}
}

// allow takes one of the statuses allowed, if there's one left. Some are allowed back as time goes
// on, up to `mostAtOnce`. s.mu must be held.
func (s *Store) allow(now time.Time) bool {
	refilled := float64(now.Sub(s.allowedAt)) / float64(refillEvery)
	s.allowed = min(mostAtOnce, s.allowed+max(0, refilled))
	s.allowedAt = now
	if s.allowed < 1 {
		return false
	}
	s.allowed--
	return true
}

// goOfflineIfQuiet takes the world offline if no status has been sent since the one it counted to
func (s *Store) goOfflineIfQuiet(sent int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sent == sent && s.latest.Online {
		s.goOffline(s.sentAt)
	}
}

// goOffline takes the world offline, stopping its clocks where they were at a time, and tells
// listeners. s.mu must be held.
func (s *Store) goOffline(at time.Time) {
	clocks := movedOn(s.latest.Clocks, at.Sub(s.sentAt))
	for i := range clocks {
		clocks[i].TicksPerSecond = 0
	}
	s.latest = Status{Online: false, Clocks: clocks}
	s.sentAt = at
	s.skins = nil
	s.tell()
}

// tell lets each listener know that the status has changed. s.mu must be held.
func (s *Store) tell() {
	for listener := range s.listeners {
		select {
		case listener <- struct{}{}:
		default:
			// It hasn't received the last change yet, so it'll get this one along with it
		}
	}
}

// shownPlayers returns the players that visitors can see, as pages see them
func (s *Store) shownPlayers(sent *[]sentPlayer) []Player {
	if sent == nil || !s.shown.Players {
		return nil
	}

	defaultSkins := s.defaultSkins()
	players := make([]Player, 0, len(*sent))
	for _, each := range *sent {
		player := each.Player
		player.Face = faceOf(each, defaultSkins)
		if !s.shown.Stats {
			player.Stats = nil
		}
		players = append(players, player)
	}
	return players
}

// faceOf returns which face a player's drawn with: their skin's, or the one of the default skins
// that the game gives them, out of as many as there are
func faceOf(player sentPlayer, defaultSkins int) string {
	if match := skinPattern.FindStringSubmatch(player.Skin); match != nil {
		return match[1]
	}
	if defaultSkins == 0 {
		return ""
	}
	return fmt.Sprintf("default-%d", floorMod(javaHashCode(player.ID), defaultSkins))
}

// shownSkins returns the hashes of the skins of the players that visitors can see
func (s *Store) shownSkins(sent *[]sentPlayer) map[string]bool {
	skins := map[string]bool{}
	if sent == nil || !s.shown.Players {
		return skins
	}
	for _, player := range *sent {
		if match := skinPattern.FindStringSubmatch(player.Skin); match != nil {
			skins[match[1]] = true
		}
	}
	return skins
}

// movedOn returns clocks moved on by how long it's been
func movedOn(clocks []Clock, since time.Duration) []Clock {
	moved := slices.Clone(clocks)
	for i, clock := range moved {
		moved[i].Ticks = clock.Ticks + clock.TicksPerSecond*since.Seconds()
	}
	return moved
}

// check returns an error for the first thing in a status that can't be used
func check(sent sentStatus) error {
	for _, clock := range sent.Clocks {
		if clock.ID == "" || !isFinite(clock.Ticks) || !isFinite(clock.TicksPerSecond) || clock.TicksPerSecond < 0 {
			return fmt.Errorf("clock %q has no ID, isn't a time, or goes backwards", clock.ID)
		}
	}
	if sent.Players == nil {
		return nil
	}
	for _, player := range *sent.Players {
		if err := checkPlayer(player); err != nil {
			return fmt.Errorf("player %q: %w", player.ID, err)
		}
	}
	return nil
}

// checkPlayer returns an error for the first thing about a player that can't be used
func checkPlayer(player sentPlayer) error {
	switch {
	case !uuidPattern.MatchString(player.ID):
		return errors.New("their ID isn't a UUID")
	case player.Name == "" || len(player.Name) > maxNameLength:
		return errors.New("they have no name, or it's too long")
	case !colourPattern.MatchString(player.Colour):
		return errors.New("their colour isn't like #33d6b4")
	case player.Place != nil && (player.Place.Dimension == "" ||
		!isFinite(player.Place.X) || !isFinite(player.Place.Y) || !isFinite(player.Place.Z)):
		return errors.New("their place has no dimension, or isn't a position")
	case len(player.Stats) > maxStats:
		return errors.New("they have too many stats")
	}
	for name, value := range player.Stats {
		if name == "" || len(name) > maxStatLength || !isFinite(value) {
			return fmt.Errorf("their stat %q has no name, or isn't a number", name)
		}
	}
	return nil
}

func isFinite(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0)
}

// javaHashCode returns what Java's UUID.hashCode() returns for a UUID, which is its two halves
// XORed together, then the two halves of that
func javaHashCode(id string) int32 {
	// It's been checked, so it's always 16 bytes of hex once the dashes are gone
	bytes, _ := hex.DecodeString(id[0:8] + id[9:13] + id[14:18] + id[19:23] + id[24:36])
	var most, least uint64
	for i := range 8 {
		most = most<<8 | uint64(bytes[i])
		least = least<<8 | uint64(bytes[i+8])
	}
	both := most ^ least
	return int32(both>>32) ^ int32(both) //nolint:gosec // Java keeps only the low 32 bits too
}

// floorMod returns what Java's Math.floorMod returns, which is never negative for a positive count
func floorMod(value int32, count int) int {
	return (int(value)%count + count) % count
}
