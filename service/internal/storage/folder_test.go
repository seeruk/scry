package storage

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/shoenig/test/must"
)

func TestFolder_Replace(t *testing.T) {
	t.Run("should replace a file, and leave nothing else behind", func(t *testing.T) {
		folder, path := openFolder(t)

		must.NoError(t, folder.Replace("some/file", []byte("old")))
		must.NoError(t, folder.Replace("some/file", []byte("new")))

		data, err := folder.Read("some/file")
		must.NoError(t, err)
		must.Eq(t, "new", string(data))
		entries, err := os.ReadDir(filepath.Join(path, "some"))
		must.NoError(t, err)
		must.Len(t, 1, entries)
	})

	t.Run("should keep the old file if the new one can't be written", func(t *testing.T) {
		folder, path := openFolder(t)
		must.NoError(t, folder.Replace("file", []byte("old")))
		must.NoError(t, os.Mkdir(filepath.Join(path, "file.tmp"), 0o750))

		must.Error(t, folder.Replace("file", []byte("new")))

		data, err := folder.Read("file")
		must.NoError(t, err)
		must.Eq(t, "old", string(data))
	})

	t.Run("should refuse files outside of the folder", func(t *testing.T) {
		folder, path := openFolder(t)

		must.Error(t, folder.Replace("../outside", nil))
		must.FileNotExists(t, filepath.Join(path, "../outside"))
	})
}

func TestFolder_Read(t *testing.T) {
	t.Run("should say when a file isn't there", func(t *testing.T) {
		folder, _ := openFolder(t)

		_, err := folder.Read("missing")
		must.ErrorIs(t, err, fs.ErrNotExist)
	})
}

func openFolder(t *testing.T) (*Folder, string) {
	t.Helper()

	path := filepath.Join(t.TempDir(), "storage")
	folder, err := OpenFolder(path)
	must.NoError(t, err)
	return folder, path
}
