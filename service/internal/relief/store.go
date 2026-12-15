package relief

import (
	"errors"
	"fmt"
	"io/fs"
	"path"
	"strconv"

	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
)

// Store keeps reliefs as files, in a folder for each level in their map's folder. Each file is
// what Marshal writes.
type Store struct {
	folder *storage.Folder
}

// NewStore returns a store that keeps its reliefs in folder.
func NewStore(folder *storage.Folder) *Store {
	return &Store{folder: folder}
}

// Read returns a relief as it's stored. It returns fs.ErrNotExist if there isn't one, and
// tile.ErrMapID if the map's ID can't be used.
func (s *Store) Read(mapID string, pos Pos) ([]byte, error) {
	file, err := reliefPath(mapID, pos)
	if err != nil {
		return nil, err
	}
	return s.folder.Read(file)
}

// Replace stores a relief, replacing the one that was there.
func (s *Store) Replace(mapID string, pos Pos, relief Relief) error {
	file, err := reliefPath(mapID, pos)
	if err != nil {
		return err
	}
	return s.folder.Replace(file, Marshal(relief))
}

// load returns a relief, or nil if there isn't one. A damaged one is the same as none, as it's
// replaced when the reliefs above it are built.
func (s *Store) load(mapID string, pos Pos) (*Relief, error) {
	data, err := s.Read(mapID, pos)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	relief, err := Unmarshal(data)
	if errors.Is(err, ErrDamaged) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &relief, nil
}

// reliefPath returns a relief's path, e.g. maps/overworld/reliefs/2/-1/3.gz
func reliefPath(mapID string, pos Pos) (string, error) {
	folder, err := tile.MapFolder(mapID)
	if err != nil {
		return "", err
	}
	if pos.Level < 0 || pos.Level > MaxLevel {
		return "", fmt.Errorf("%w: there's no level %d", fs.ErrNotExist, pos.Level)
	}
	return path.Join(folder, "reliefs", strconv.Itoa(pos.Level), strconv.Itoa(pos.X), strconv.Itoa(pos.Z)+".gz"), nil
}
