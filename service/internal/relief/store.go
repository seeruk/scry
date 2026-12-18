package relief

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"strconv"
	"strings"
	"time"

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

// Replace stores a relief, replacing the one that was there, and returns whether it's different. It
// only writes one that's different.
func (s *Store) Replace(mapID string, pos Pos, relief Relief) (bool, error) {
	file, err := reliefPath(mapID, pos)
	if err != nil {
		return false, err
	}
	before, err := s.folder.Read(file)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return false, err
	}

	after := Marshal(relief)
	if bytes.Equal(before, after) {
		return false, nil
	}
	return true, s.folder.Replace(file, after)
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

// Times returns when each of a map's reliefs was last written.
func (s *Store) Times(mapID string) (map[Pos]time.Time, error) {
	folder, err := tile.MapFolder(mapID)
	if err != nil {
		return nil, err
	}

	times := map[Pos]time.Time{}
	for level := 0; level <= MaxLevel; level++ {
		levelFolder := path.Join(folder, "reliefs", strconv.Itoa(level))
		columns, err := s.folder.ReadDir(levelFolder)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		for _, column := range columns {
			x, err := strconv.Atoi(column.Name())
			if err != nil || !column.IsDir() {
				continue
			}
			if err := s.addTimes(times, path.Join(levelFolder, column.Name()), level, x); err != nil {
				return nil, err
			}
		}
	}
	return times, nil
}

// addTimes adds when each relief in a column of a level was last written
func (s *Store) addTimes(times map[Pos]time.Time, folder string, level, x int) error {
	files, err := s.folder.ReadDir(folder)
	if err != nil {
		return err
	}
	for _, file := range files {
		z, err := strconv.Atoi(strings.TrimSuffix(file.Name(), ".gz"))
		if err != nil || file.IsDir() || !strings.HasSuffix(file.Name(), ".gz") {
			continue
		}
		info, err := file.Info()
		// It could have been deleted since it was listed
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		times[Pos{Level: level, X: x, Z: z}] = info.ModTime()
	}
	return nil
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
