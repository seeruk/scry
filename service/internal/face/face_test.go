package face

import (
	"archive/zip"
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"

	"github.com/seeruk/scry/service/internal/storage"
	"github.com/shoenig/test/must"
)

var (
	red        = color.NRGBA{R: 255, A: 255}
	blue       = color.NRGBA{B: 255, A: 255}
	seeThrough = color.NRGBA{R: 9, G: 9, B: 9}
)

func TestMake(t *testing.T) {
	t.Run("should make the face opaque", func(t *testing.T) {
		skin := newSkin(64)
		skin.SetNRGBA(8, 8, color.NRGBA{R: 255, A: 0})

		must.Eq(t, red, pixel(t, skin, 0))
	})

	t.Run("should draw the hat layer over the face", func(t *testing.T) {
		skin := newSkin(64)
		skin.SetNRGBA(40, 8, blue)
		skin.SetNRGBA(41, 8, color.NRGBA{B: 255, A: 128})

		must.Eq(t, blue, pixel(t, skin, 0))
		must.Eq(t, color.NRGBA{R: 127, B: 128, A: 255}, pixel(t, skin, 1))
		must.Eq(t, red, pixel(t, skin, 2))
	})

	t.Run("should leave out the hat layer of an old skin if it can't be seen through", func(t *testing.T) {
		skin := newSkin(32)
		fill(skin, image.Rect(32, 0, 64, 32), blue)

		must.Eq(t, red, pixel(t, skin, 0))
	})

	t.Run("should keep the hat layer of an old skin if some can be seen through", func(t *testing.T) {
		skin := newSkin(32)
		fill(skin, image.Rect(32, 0, 64, 32), blue)
		skin.SetNRGBA(63, 31, seeThrough)

		must.Eq(t, blue, pixel(t, skin, 0))
	})

	t.Run("should refuse images that aren't skins", func(t *testing.T) {
		_, err := Make(image.NewNRGBA(image.Rect(0, 0, 128, 128)))

		must.ErrorIs(t, err, ErrNotSkin)
	})
}

func TestStore_defaults(t *testing.T) {
	t.Run("should make the faces of the asset pack's default skins", func(t *testing.T) {
		store := newStore(t, func() (*os.File, error) { return assetPack(t, 2), nil })

		must.Eq(t, 2, store.DefaultSkins())
		face, err := store.Read("default-1")
		must.NoError(t, err)
		must.Eq(t, red, pixelOf(t, face, 0, 0))
		_, err = store.Read("default-2")
		must.ErrorIs(t, err, fs.ErrNotExist)
	})

	t.Run("should have none without an asset pack", func(t *testing.T) {
		store := newStore(t, func() (*os.File, error) { return nil, fs.ErrNotExist })

		must.Eq(t, 0, store.DefaultSkins())
		_, err := store.Read("default-0")
		must.ErrorIs(t, err, fs.ErrNotExist)
	})
}

func TestStore_Fetch(t *testing.T) {
	t.Run("should fetch a skin once, and keep its face", func(t *testing.T) {
		var fetched atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fetched.Add(1)
			must.Eq(t, "/texture/1a4a", r.URL.Path)
			must.NoError(t, png.Encode(w, newSkin(64)))
		}))
		defer server.Close()
		store := newStore(t, noAssetPack)
		store.textureServer = server.URL + "/texture/"

		_, err := store.Read("1a4a")
		must.ErrorIs(t, err, fs.ErrNotExist)
		fetched1, err := store.Fetch(t.Context(), "1a4a")
		must.NoError(t, err)
		read, err := store.Read("1a4a")
		must.NoError(t, err)

		must.Eq(t, fetched1, read)
		must.Eq(t, 1, fetched.Load())
	})

	t.Run("should fail if the texture server hasn't got it", func(t *testing.T) {
		server := httptest.NewServer(http.NotFoundHandler())
		defer server.Close()
		store := newStore(t, noAssetPack)
		store.textureServer = server.URL + "/texture/"

		_, err := store.Fetch(t.Context(), "1a4a")

		must.Error(t, err)
	})

	t.Run("should only fetch skins by their hash", func(t *testing.T) {
		store := newStore(t, noAssetPack)

		_, err := store.Fetch(t.Context(), "../other")

		must.ErrorIs(t, err, fs.ErrNotExist)
	})
}

// newSkin returns a skin of 64 by a height, with a red face, and nothing else
func newSkin(height int) *image.NRGBA {
	skin := image.NewNRGBA(image.Rect(0, 0, 64, height))
	fill(skin, image.Rect(8, 8, 16, 16), red)
	return skin
}

func fill(skin *image.NRGBA, area image.Rectangle, colour color.NRGBA) {
	for y := area.Min.Y; y < area.Max.Y; y++ {
		for x := area.Min.X; x < area.Max.X; x++ {
			skin.SetNRGBA(x, y, colour)
		}
	}
}

// pixel returns a pixel along the top of a skin's face
func pixel(t *testing.T, skin image.Image, x int) color.NRGBA {
	t.Helper()

	face, err := Make(skin)
	must.NoError(t, err)
	return pixelOf(t, face, x, 0)
}

// pixelOf returns a pixel of a face
func pixelOf(t *testing.T, face []byte, x, y int) color.NRGBA {
	t.Helper()

	decoded, err := png.Decode(bytes.NewReader(face))
	must.NoError(t, err)
	// The model always gives NRGBA
	converted, _ := color.NRGBAModel.Convert(decoded.At(x, y)).(color.NRGBA)
	return converted
}

// assetPack returns an asset pack, opened to read, with some default skins
func assetPack(t *testing.T, skins int) *os.File {
	t.Helper()

	file, err := os.Create(t.TempDir() + "/asset-pack.zip")
	must.NoError(t, err)
	files := zip.NewWriter(file)
	for number := range skins {
		skin, err := files.Create(fmt.Sprintf("skins/%d.png", number))
		must.NoError(t, err)
		must.NoError(t, png.Encode(skin, newSkin(64)))
	}
	must.NoError(t, files.Close())
	return file
}

func newStore(t *testing.T, openAssetPack func() (*os.File, error)) *Store {
	t.Helper()

	folder, err := storage.OpenFolder(t.TempDir())
	must.NoError(t, err)
	return NewStore(folder, openAssetPack)
}

func noAssetPack() (*os.File, error) {
	return nil, fs.ErrNotExist
}
