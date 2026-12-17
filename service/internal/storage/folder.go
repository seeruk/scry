// Package storage keeps files in the service's storage folder.
package storage

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"sync"
)

// Folder is a folder that files are kept in. Files are named by their paths in it, and nothing
// outside of it can be reached.
type Folder struct {
	root *os.Root
	// Held while replacing a file, so that two can't write the same unfinished one
	replacing sync.Mutex
}

// OpenFolder returns the folder at a path, making it if there isn't one.
func OpenFolder(path string) (*Folder, error) {
	if err := os.MkdirAll(path, 0o750); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(path)
	if err != nil {
		return nil, err
	}
	return &Folder{root: root}, nil
}

// OpenFolder returns a folder in this one, making it if there isn't one.
func (f *Folder) OpenFolder(dir string) (*Folder, error) {
	if err := f.root.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}
	root, err := f.root.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	return &Folder{root: root}, nil
}

// Open opens a file to read. It returns fs.ErrNotExist if it's not there.
func (f *Folder) Open(file string) (*os.File, error) {
	return f.root.Open(file)
}

// ReadDir returns what's in a folder, sorted by name. It returns fs.ErrNotExist if it's not there.
func (f *Folder) ReadDir(dir string) ([]fs.DirEntry, error) {
	return fs.ReadDir(f.root.FS(), dir)
}

// Read returns what's in a file. It returns fs.ErrNotExist if it's not there.
func (f *Folder) Read(file string) ([]byte, error) {
	return f.root.ReadFile(file)
}

// Replace writes a file, making any folders it's in. It's swapped in once it's complete, so it's
// never read half written. After a power cut, it can still go back to how it was before.
func (f *Folder) Replace(file string, data []byte) error {
	f.replacing.Lock()
	defer f.replacing.Unlock()

	if err := f.root.MkdirAll(path.Dir(file), 0o750); err != nil {
		return err
	}

	unfinished := file + ".tmp"
	if err := f.writeSynced(unfinished, data); err != nil {
		return err
	}
	return f.root.Rename(unfinished, file)
}

// writeSynced only returns once the file's on the disk, not just in memory.
func (f *Folder) writeSynced(file string, data []byte) error {
	out, err := f.root.Create(file)
	if err != nil {
		return err
	}

	_, err = out.Write(data)
	return errors.Join(err, out.Sync(), out.Close())
}
