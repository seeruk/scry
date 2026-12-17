package storage

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
)

const (
	// layoutFile is where the layout's version is kept, in the storage folder
	layoutFile = "store.json"
	// layoutVersion goes up whenever something in the storage folder moves
	layoutVersion = 1
)

// ErrLayout is returned for a storage folder that's laid out in another version.
var ErrLayout = errors.New("the storage folder is laid out in another version")

type layout struct {
	Version int `json:"version"`
}

// PrepareLayout makes sure that a storage folder is laid out as this version of the service lays it
// out. It writes down the layout's version if the folder's empty, and returns ErrLayout if it's in
// another version, or is from before versions were written down.
func PrepareLayout(folder *Folder) error {
	data, err := folder.Read(layoutFile)
	if errors.Is(err, fs.ErrNotExist) {
		return startLayout(folder)
	}
	if err != nil {
		return err
	}

	var stored layout
	if err := json.Unmarshal(data, &stored); err != nil {
		return fmt.Errorf("read %s: %w", layoutFile, err)
	}
	if stored.Version != layoutVersion {
		return fmt.Errorf("%w: it's in version %d, and this service only knows %d",
			ErrLayout, stored.Version, layoutVersion)
	}
	return nil
}

// startLayout writes down the layout's version in an empty folder
func startLayout(folder *Folder) error {
	entries, err := folder.ReadDir(".")
	if err != nil {
		return err
	}
	if len(entries) > 0 {
		return fmt.Errorf("%w: it has no %s, so it's from before there were several worlds. "+
			"Import every world again into an empty folder", ErrLayout, layoutFile)
	}
	// Encoding a plain field can't fail
	data, _ := json.Marshal(layout{Version: layoutVersion})
	return folder.Replace(layoutFile, data)
}
