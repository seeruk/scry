// Package looks keeps what maps are drawn with: an asset pack, and the server's biomes.
package looks

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/seeruk/scry/service/internal/storage"
)

const (
	assetPackFile = "asset-pack.zip"
	biomesFile    = "biomes.json"

	// maxDetailsSize is far more than an asset pack's details need. It's only to stop a damaged one
	// from unzipping to more than fits in memory.
	maxDetailsSize = 1 << 20
)

// The versions of the asset pack's and biomes' formats that are stored, and that visitors' browsers
// can read
const (
	AssetPackFormat = 1
	BiomesFormat    = 1
)

var (
	// ErrFormat is returned for a version of a format that isn't supported.
	ErrFormat = errors.New("unsupported version of the format")
	// ErrDamaged is returned for something that isn't in the right format at all.
	ErrDamaged = errors.New("not in the right format")
)

// Store keeps the asset pack and biomes as files, exactly as they were sent.
type Store struct {
	folder *storage.Folder
}

// NewStore returns a store that keeps its files in folder.
func NewStore(folder *storage.Folder) *Store {
	return &Store{folder: folder}
}

// OpenAssetPack opens the asset pack to read. It returns fs.ErrNotExist if there isn't one.
func (s *Store) OpenAssetPack() (*os.File, error) {
	return s.folder.Open(assetPackFile)
}

// AssetPackHash returns the asset pack's SHA-256, in hex. It returns fs.ErrNotExist if there isn't
// one.
func (s *Store) AssetPackHash() (string, error) {
	file, err := s.OpenAssetPack()
	if err != nil {
		return "", err
	}
	defer file.Close() //nolint:errcheck // It's only been read

	return hashOf(file)
}

// ReplaceAssetPack stores an asset pack, replacing the last one. It returns ErrFormat or ErrDamaged
// if visitors' browsers couldn't read it.
func (s *Store) ReplaceAssetPack(data []byte) error {
	details, err := assetPackDetails(data)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	if err := checkFormat(details, AssetPackFormat); err != nil {
		return err
	}
	return s.folder.Replace(assetPackFile, data)
}

// OpenBiomes opens the biomes to read. It returns fs.ErrNotExist if there aren't any.
func (s *Store) OpenBiomes() (*os.File, error) {
	return s.folder.Open(biomesFile)
}

// BiomesHash returns the biomes' SHA-256, in hex. It returns fs.ErrNotExist if there aren't any.
func (s *Store) BiomesHash() (string, error) {
	file, err := s.OpenBiomes()
	if err != nil {
		return "", err
	}
	defer file.Close() //nolint:errcheck // It's only been read

	return hashOf(file)
}

// ReplaceBiomes stores the server's biomes, replacing the last ones. It returns ErrFormat or
// ErrDamaged if visitors' browsers couldn't read them.
func (s *Store) ReplaceBiomes(data []byte) error {
	if err := checkFormat(data, BiomesFormat); err != nil {
		return err
	}
	return s.folder.Replace(biomesFile, data)
}

func hashOf(file io.Reader) (string, error) {
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

// assetPackDetails returns the pack.json in an asset pack.
func assetPackDetails(data []byte) ([]byte, error) {
	pack, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, err
	}
	file, err := pack.Open("pack.json")
	if err != nil {
		return nil, err
	}
	defer file.Close() //nolint:errcheck // It's only been read

	return io.ReadAll(io.LimitReader(file, maxDetailsSize))
}

// checkFormat checks the format in some JSON, which is the version that it's written in.
func checkFormat(data []byte, supported int) error {
	var versioned struct {
		Format int `json:"format"`
	}
	if err := json.Unmarshal(data, &versioned); err != nil {
		return fmt.Errorf("%w: %w", ErrDamaged, err)
	}
	if versioned.Format != supported {
		return fmt.Errorf("%w: %d", ErrFormat, versioned.Format)
	}
	return nil
}
