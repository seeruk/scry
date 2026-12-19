// Package layer keeps the layers of areas that other mods put on a world's maps, which its
// connector sends all at once.
package layer

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/seeruk/scry/service/internal/storage"
)

// Format is the version of the format that layers are sent and stored in
const Format = 1

var (
	// ErrFormat is returned for layers in another version of the format.
	ErrFormat = errors.New("unsupported version of the layers' format")
	// ErrDamaged is returned for layers that aren't layers at all, or that break the format's rules.
	ErrDamaged = errors.New("not layers")
	// ErrTooSoon is returned for layers that came too soon after the last ones.
	ErrTooSoon = errors.New("too soon after the last layers")
)

const (
	// MaxNameLength is the most characters that a layer's or area's name can have, as the API
	// allows.
	MaxNameLength = 50
	// MaxDescriptionLength is the most characters that an area's description can have, as the API
	// allows.
	MaxDescriptionLength = 200
)

const (
	layersFile = "layers.json"
	// mostAtOnce is how many messages can come at once, e.g. after one's held up on the way, and one
	// more is allowed each `refillEvery` after that
	mostAtOnce  = 2
	refillEvery = time.Second
)

var (
	// A namespace and a path, as the game's IDs have, e.g. dimensions'
	idPattern     = regexp.MustCompile(`^[a-z0-9_.-]+:[a-z0-9_./-]+$`)
	colourPattern = regexp.MustCompile(`^#[0-9a-f]{6}$`)
)

// Layer is a named group of areas that a mod puts on maps.
type Layer struct {
	// ID identifies the layer, e.g. "seers-resource-zones:zones".
	ID   string `json:"id"`
	Name string `json:"name"`
	// Colour is the layer's colour, e.g. "#e8801a", which is empty for pages to pick one.
	Colour string `json:"colour,omitempty"`
	Areas  []Area `json:"areas"`
}

// Area is a part of a map with a name, and maybe a description.
type Area struct {
	// Dimension is the ID of the dimension it's in, e.g. "minecraft:overworld".
	Dimension string `json:"dimension"`
	Name      string `json:"name"`
	// Description is more about it, which is empty if there's none.
	Description string `json:"description,omitempty"`
	// Rectangles are the blocks it covers.
	Rectangles []Rectangle `json:"rectangles"`
}

// Rectangle is blocks in a rectangle, as the x and z of the north-western block, then of the
// south-eastern one: west, north, east, and south.
type Rectangle [4]int

// UnmarshalJSON reads a rectangle, which has to have exactly four numbers.
func (r *Rectangle) UnmarshalJSON(data []byte) error {
	var numbers []int
	if err := json.Unmarshal(data, &numbers); err != nil {
		return err
	}
	if len(numbers) != len(r) {
		return fmt.Errorf("a rectangle has %d numbers, not 4", len(numbers))
	}
	*r = Rectangle(numbers)
	return nil
}

// message is the layers as the connector sends them, and as they're stored
type message struct {
	Format int     `json:"format"`
	Layers []Layer `json:"layers"`
}

// Store keeps a world's latest layers as a file, and tells listeners when they change. The world
// has none until the connector sends them.
type Store struct {
	folder *storage.Folder
	now    func() time.Time

	// Held while the layers, or who's listening, are read or changed
	mu sync.Mutex
	// stored is the file's contents, which is nil until they're first needed
	stored []byte
	layers []Layer
	// allowed is how many more messages are allowed straight away, as of allowedAt
	allowed   float64
	allowedAt time.Time
	listeners map[chan struct{}]bool
}

// NewStore returns a store that keeps the layers in folder.
func NewStore(folder *storage.Folder) *Store {
	return &Store{folder: folder, now: time.Now, allowed: mostAtOnce, listeners: map[chan struct{}]bool{}}
}

// Layers returns the latest layers, in the order the connector sent them. It returns ErrDamaged if
// their file is damaged.
func (s *Store) Layers() ([]Layer, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := s.read(); err != nil {
		return nil, err
	}
	return s.layers, nil
}

// Replace stores the layers that the connector sends, replacing all of the latest, even if their
// file is damaged, and tells listeners if they've changed. It returns ErrFormat if they're in
// another version of the format, ErrDamaged if they aren't layers, or ErrTooSoon if more have come
// recently than are allowed.
func (s *Store) Replace(data []byte) error {
	var sent message
	if err := json.Unmarshal(data, &sent); err != nil {
		return fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	if sent.Format != Format {
		return fmt.Errorf("%w: %d", ErrFormat, sent.Format)
	}
	if err := check(sent.Layers); err != nil {
		return fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	// Encoding plain fields can't fail, and it leaves out anything that isn't in the format
	stored, _ := json.Marshal(sent)

	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.allow(s.now()) {
		return ErrTooSoon
	}
	if err := s.read(); err != nil && !errors.Is(err, ErrDamaged) {
		return err
	}
	if bytes.Equal(stored, s.stored) {
		return nil
	}
	if err := s.folder.Replace(layersFile, stored); err != nil {
		return err
	}
	s.stored, s.layers = stored, sent.Layers
	s.tell()
	return nil
}

// Listen returns a channel that's sent to when the layers change, and a function that stops it.
// Changes that come before the last is received are sent as one.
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

// read reads the layers from their file, if they haven't been yet. s.mu must be held.
func (s *Store) read() error {
	if s.stored != nil {
		return nil
	}
	data, err := s.folder.Read(layersFile)
	if errors.Is(err, fs.ErrNotExist) {
		s.stored, s.layers = []byte{}, []Layer{}
		return nil
	}
	if err != nil {
		return err
	}
	var stored message
	if err := json.Unmarshal(data, &stored); err != nil {
		return fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	if stored.Layers == nil {
		stored.Layers = []Layer{}
	}
	s.stored, s.layers = data, stored.Layers
	return nil
}

// allow takes one of the messages allowed, if there's one left. Some are allowed back as time goes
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

// tell lets each listener know that the layers have changed. s.mu must be held.
func (s *Store) tell() {
	for listener := range s.listeners {
		select {
		case listener <- struct{}{}:
		default:
			// It hasn't received the last change yet, so it'll get this one along with it
		}
	}
}

// check returns an error for the first of the layers that breaks the format's rules
func check(layers []Layer) error {
	if layers == nil {
		return errors.New("it has no layers field")
	}
	ids := map[string]bool{}
	for _, l := range layers {
		if err := checkLayer(l); err != nil {
			return err
		}
		if ids[l.ID] {
			return fmt.Errorf("two layers have the ID %q", l.ID)
		}
		ids[l.ID] = true
	}
	return nil
}

// checkLayer returns an error if a layer breaks the format's rules
func checkLayer(l Layer) error {
	switch {
	case !idPattern.MatchString(l.ID):
		return fmt.Errorf("a layer's ID isn't a namespace and a path: %q", l.ID)
	case !IsText(l.Name, MaxNameLength):
		return fmt.Errorf("layer %q has no name, or one that's too long", l.ID)
	case l.Colour != "" && !colourPattern.MatchString(l.Colour):
		return fmt.Errorf("layer %q's colour isn't like #e8801a: %q", l.ID, l.Colour)
	case l.Areas == nil:
		return fmt.Errorf("layer %q has no areas field", l.ID)
	}
	for _, a := range l.Areas {
		if err := checkArea(a); err != nil {
			return fmt.Errorf("layer %q: %w", l.ID, err)
		}
	}
	return nil
}

// checkArea returns an error if an area breaks the format's rules
func checkArea(a Area) error {
	switch {
	case !idPattern.MatchString(a.Dimension):
		return fmt.Errorf("an area's dimension isn't a namespace and a path: %q", a.Dimension)
	case !IsText(a.Name, MaxNameLength):
		return errors.New("an area has no name, or one that's too long")
	case a.Description != "" && !IsText(a.Description, MaxDescriptionLength):
		return fmt.Errorf("area %q's description is blank, or too long", a.Name)
	case len(a.Rectangles) == 0:
		return fmt.Errorf("area %q has no rectangles", a.Name)
	}
	for _, r := range a.Rectangles {
		west, north, east, south := r[0], r[1], r[2], r[3]
		if east < west || south < north {
			return fmt.Errorf("area %q has a rectangle that's back to front: %v", a.Name, r)
		}
	}
	return nil
}

// IsText returns whether text isn't blank, and has up to most characters, counting each Unicode
// code point as one. What's blank is as the API's Java sees it, so nothing that it allows is
// refused.
func IsText(text string, most int) bool {
	return strings.ContainsFunc(text, isNotJavaWhitespace) && utf8.RuneCountInString(text) <= most
}

// isNotJavaWhitespace returns whether a character isn't whitespace to Java's
// `Character.isWhitespace`, which leaves out non-breaking spaces, but has some control characters
func isNotJavaWhitespace(r rune) bool {
	switch r {
	case '\u00a0', '\u2007', '\u202f':
		return true
	case '\t', '\n', '\v', '\f', '\r', '\u001c', '\u001d', '\u001e', '\u001f':
		return false
	}
	return !unicode.In(r, unicode.Zs, unicode.Zl, unicode.Zp)
}
