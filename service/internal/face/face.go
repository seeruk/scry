// Package face makes players' faces from their skins, as the game draws them, and keeps them.
package face

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"regexp"
	"strconv"
	"sync"
	"time"

	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/storage"
	"golang.org/x/sync/singleflight"
)

// ErrNotSkin is returned for an image that isn't a skin.
var ErrNotSkin = errors.New("not a skin")

const (
	// textureServer is Mojang's, which is the only place skins are fetched from
	textureServer = "https://textures.minecraft.net/texture/"
	// facesFolder is where faces made from skins on the texture server are kept
	facesFolder = "faces"
	// maxSkinSize is far more than a skin's PNG needs
	maxSkinSize = 1 << 20
	// fetchTimeout is how long fetching a skin can take
	fetchTimeout = 10 * time.Second
	// width is how wide a face is, and how high, in pixels
	width = 8
)

var (
	// A skin's hash, from the end of its address on the texture server
	hashPattern = regexp.MustCompile(`^[0-9a-f]{1,128}$`)
	// One of the asset pack's default skins, by its number
	defaultPattern = regexp.MustCompile(`^default-(\d{1,4})$`)
)

// Store keeps the faces made from skins on Mojang's texture server as files, and makes the faces of
// the default skins in a world's asset pack whenever it changes.
type Store struct {
	folder        *storage.Folder
	openAssetPack func() (*os.File, error)
	client        *http.Client
	textureServer string
	fetches       singleflight.Group

	// Held while the default skins' faces are read or made
	mu sync.Mutex
	// defaults are the faces of the asset pack's default skins, and `defaultsOf` is when the asset
	// pack that they're made from was changed
	defaults   [][]byte
	defaultsOf time.Time
}

// NewStore returns a store that keeps faces in folder, and reads default skins from the asset pack
// that openAssetPack opens, which returns fs.ErrNotExist if there isn't one.
func NewStore(folder *storage.Folder, openAssetPack func() (*os.File, error)) *Store {
	return &Store{
		folder:        folder,
		openAssetPack: openAssetPack,
		client:        &http.Client{Timeout: fetchTimeout},
		textureServer: textureServer,
	}
}

// Read returns a face as an 8 by 8 PNG: one that's been made from a skin's hash, or a default
// skin's, e.g. "default-3". It returns fs.ErrNotExist for a face that doesn't exist yet.
func (s *Store) Read(face string) ([]byte, error) {
	if match := defaultPattern.FindStringSubmatch(face); match != nil {
		// It's only digits, so it's always a number
		number, _ := strconv.Atoi(match[1])
		return s.defaultFace(number)
	}
	if !hashPattern.MatchString(face) {
		return nil, fs.ErrNotExist
	}
	return s.folder.Read(facePath(face))
}

// DefaultSkins returns how many default skins the asset pack has, which is 0 if there isn't one, or
// it can't be read.
func (s *Store) DefaultSkins() int {
	faces, err := s.defaultFaces()
	if err != nil {
		return 0
	}
	return len(faces)
}

// Fetch fetches the skin with a hash from Mojang's texture server, and makes its face, then keeps
// it, and returns it. A skin that's already being fetched isn't fetched again.
func (s *Store) Fetch(ctx context.Context, hash string) ([]byte, error) {
	if !hashPattern.MatchString(hash) {
		return nil, fs.ErrNotExist
	}
	face, err, _ := s.fetches.Do(hash, func() (any, error) {
		// It carries on for anyone else waiting for it, even if whoever started it stops waiting
		return s.fetch(context.WithoutCancel(ctx), hash)
	})
	if err != nil {
		return nil, err
	}
	return face.([]byte), nil //nolint:forcetypeassert // fetch only returns []byte
}

func (s *Store) fetch(ctx context.Context, hash string) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, s.textureServer+hash, nil)
	if err != nil {
		return nil, err
	}
	reply, err := s.client.Do(request)
	if err != nil {
		return nil, errslog.Wrap(err, "fetch skin", "hash", hash)
	}
	defer reply.Body.Close() //nolint:errcheck // It's only been read
	if reply.StatusCode != http.StatusOK {
		return nil, errslog.Wrap(fmt.Errorf("the texture server replied with %d", reply.StatusCode), "fetch skin",
			"hash", hash)
	}

	skin, err := png.Decode(io.LimitReader(reply.Body, maxSkinSize))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrNotSkin, err)
	}
	face, err := Make(skin)
	if err != nil {
		return nil, err
	}
	return face, s.folder.Replace(facePath(hash), face)
}

// defaultFace returns the face of the asset pack's default skin with a number, or fs.ErrNotExist if
// there isn't one
func (s *Store) defaultFace(number int) ([]byte, error) {
	faces, err := s.defaultFaces()
	if err != nil {
		return nil, err
	}
	if number >= len(faces) {
		return nil, fs.ErrNotExist
	}
	return faces[number], nil
}

// defaultFaces returns the faces of the asset pack's default skins, making them again if it's
// changed since they were made
func (s *Store) defaultFaces() ([][]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	file, err := s.openAssetPack()
	if err != nil {
		return nil, err
	}
	defer file.Close() //nolint:errcheck // It's only been read
	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if info.ModTime().Equal(s.defaultsOf) {
		return s.defaults, nil
	}

	faces, err := defaultFacesIn(file, info.Size())
	if err != nil {
		return nil, err
	}
	s.defaults = faces
	s.defaultsOf = info.ModTime()
	return faces, nil
}

// defaultFacesIn makes the faces of the default skins in an asset pack, which are numbered from 0
func defaultFacesIn(pack io.ReaderAt, size int64) ([][]byte, error) {
	files, err := zip.NewReader(pack, size)
	if err != nil {
		return nil, errslog.Wrap(err, "read asset pack")
	}

	var faces [][]byte
	for number := 0; ; number++ {
		file, err := files.Open(fmt.Sprintf("skins/%d.png", number))
		if errors.Is(err, fs.ErrNotExist) {
			return faces, nil
		}
		if err != nil {
			return nil, err
		}
		skin, err := png.Decode(io.LimitReader(file, maxSkinSize))
		_ = file.Close() // It's only been read
		if err != nil {
			return nil, fmt.Errorf("%w: default skin %d: %w", ErrNotSkin, number, err)
		}
		face, err := Make(skin)
		if err != nil {
			return nil, fmt.Errorf("default skin %d: %w", number, err)
		}
		faces = append(faces, face)
	}
}

// Make makes a skin's face, as an 8 by 8 PNG, as the game draws a head from the front: the face
// with nothing see through, then the hat layer over it. Skins from before they had a second layer
// are 64 by 32, and only have a hat layer if some of its area can be seen through. It returns
// ErrNotSkin if it isn't a skin.
func Make(skin image.Image) ([]byte, error) {
	bounds := skin.Bounds()
	if bounds.Dx() != 64 || (bounds.Dy() != 64 && bounds.Dy() != 32) {
		return nil, fmt.Errorf("%w: it's %d by %d", ErrNotSkin, bounds.Dx(), bounds.Dy())
	}
	at := func(x, y int) color.NRGBA {
		// The model always gives NRGBA
		pixel, _ := color.NRGBAModel.Convert(skin.At(bounds.Min.X+x, bounds.Min.Y+y)).(color.NRGBA)
		return pixel
	}
	hasHat := bounds.Dy() == 64 || canSeeThrough(at, image.Rect(32, 0, 64, 32))

	face := image.NewNRGBA(image.Rect(0, 0, width, width))
	for y := range width {
		for x := range width {
			pixel := at(8+x, 8+y)
			pixel.A = 255
			if hasHat {
				pixel = over(at(40+x, 8+y), pixel)
			}
			face.SetNRGBA(x, y, pixel)
		}
	}

	var encoded bytes.Buffer
	// Encoding to memory can't fail
	_ = png.Encode(&encoded, face)
	return encoded.Bytes(), nil
}

// canSeeThrough returns whether any of an area of a skin is see through, as the game counts it
func canSeeThrough(at func(x, y int) color.NRGBA, area image.Rectangle) bool {
	for y := area.Min.Y; y < area.Max.Y; y++ {
		for x := area.Min.X; x < area.Max.X; x++ {
			if at(x, y).A < 128 {
				return true
			}
		}
	}
	return false
}

// over returns a pixel drawn over an opaque one
func over(top, under color.NRGBA) color.NRGBA {
	blend := func(a, b uint8) uint8 {
		blended := (uint32(a)*uint32(top.A) + uint32(b)*(255-uint32(top.A)) + 127) / 255
		return uint8(blended) //nolint:gosec // It's at most 255
	}
	return color.NRGBA{R: blend(top.R, under.R), G: blend(top.G, under.G), B: blend(top.B, under.B), A: 255}
}

func facePath(hash string) string {
	return path.Join(facesFolder, hash+".png")
}
