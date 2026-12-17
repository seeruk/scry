package storage

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/shoenig/test/must"
)

func TestPrepareLayout(t *testing.T) {
	t.Run("should write down the version in an empty folder, then accept it", func(t *testing.T) {
		folder, path := openFolder(t)

		must.NoError(t, PrepareLayout(folder))
		data, err := os.ReadFile(filepath.Join(path, layoutFile))
		must.NoError(t, err)
		must.Eq(t, `{"version":1}`, string(data))
		must.NoError(t, PrepareLayout(folder))
	})

	t.Run("should refuse a folder from before the version was written down", func(t *testing.T) {
		folder, path := openFolder(t)
		must.NoError(t, os.WriteFile(filepath.Join(path, "maps.json"), []byte("{}"), 0o600))

		must.ErrorIs(t, PrepareLayout(folder), ErrLayout)
	})

	t.Run("should refuse another version", func(t *testing.T) {
		folder, path := openFolder(t)
		must.NoError(t, os.WriteFile(filepath.Join(path, layoutFile), []byte(`{"version":2}`), 0o600))

		must.ErrorIs(t, PrepareLayout(folder), ErrLayout)
	})
}

func TestFolder_OpenFolder(t *testing.T) {
	t.Run("should open a folder in it, which can't reach outside of itself", func(t *testing.T) {
		folder, path := openFolder(t)

		inner, err := folder.OpenFolder("worlds/one")
		must.NoError(t, err)
		must.NoError(t, inner.Replace("file", []byte("data")))
		_, err = os.Stat(filepath.Join(path, "worlds/one/file"))
		must.NoError(t, err)
		must.Error(t, inner.Replace("../two/file", []byte("data")))
	})
}
