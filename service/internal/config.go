// Package internal has the configuration and dependencies of the service.
package internal

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"regexp"
	"strings"

	"github.com/go-viper/mapstructure/v2"
	"github.com/knadh/koanf/parsers/yaml"
	"github.com/knadh/koanf/providers/file"
	"github.com/knadh/koanf/v2"
	"github.com/seeruk/go-errslog"
	"github.com/seeruk/koanfenv"
	"github.com/seeruk/koanfsecrets"
	"github.com/seeruk/scry/service/internal/layer"
	"github.com/seeruk/scry/service/internal/status"
	"github.com/seeruk/scry/service/internal/world"
)

var (
	// The connector only allows keys like this too, as they're sent in a header
	connectorKey = regexp.MustCompile(`^[!-~]+$`)
	// The same as for map IDs, as both name folders
	worldID = regexp.MustCompile(`^[a-z0-9_-]+$`)
	// A namespace and a path, as the game's IDs have, e.g. dimensions'
	gameID   = regexp.MustCompile(`^[a-z0-9_.-]+:[a-z0-9_./-]+$`)
	colour   = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	yamlLine = regexp.MustCompile(`line \d+`)
)

// Config holds all of the service's configuration.
type Config struct {
	HTTP    HTTPConfig    `koanf:"http"`
	Logger  LoggerConfig  `koanf:"logger"`
	Storage StorageConfig `koanf:"storage"`
	// Worlds is the worlds that the service shows, in the order that visitors see them.
	Worlds []WorldConfig `koanf:"worlds"`
}

// HTTPConfig holds configuration for the HTTP server.
type HTTPConfig struct {
	Address string `koanf:"address"`
}

// LoggerConfig holds configuration for the logger.
type LoggerConfig struct {
	Level slog.Level `koanf:"level"`
}

// StorageConfig holds configuration for storing maps.
type StorageConfig struct {
	// Path is the folder that maps are stored in.
	Path string `koanf:"path"`
}

// WorldConfig holds the configuration of one of the worlds that the service shows.
type WorldConfig struct {
	// ID identifies the world, so it must be unique. It's also the name of its folder.
	ID string `koanf:"id"`
	// Name is the world's name, as visitors see it.
	Name string `koanf:"name"`
	// Key is the secret that the world's connector is known by, so it must be unique. Archived
	// worlds don't need one.
	Key string `koanf:"key"`
	// Archived is whether the world is no longer played, so its connector is refused.
	Archived bool `koanf:"archived"`
	// ShowPlayers is whether visitors can see the players that the world's connector sends, which
	// they can if it isn't set.
	ShowPlayers *bool `koanf:"show_players"`
	// ShowPlayerStats is whether visitors can see how players are doing, e.g. their health, which
	// they can if it isn't set.
	ShowPlayerStats *bool `koanf:"show_player_stats"`
	// ShowBanners is whether visitors can see the named banners that the world's connector sends,
	// which they can if it isn't set.
	ShowBanners *bool `koanf:"show_banners"`
	// ShowLayers is whether visitors can see the layers of areas that the world's connector sends,
	// which they can if it isn't set.
	ShowLayers *bool `koanf:"show_layers"`
	// Accent is the colour of selected controls in the world, e.g. "#a4cc87", which is the page's
	// own if it isn't set.
	Accent string `koanf:"accent"`
	// Maps has how visitors see the world's maps, where it differs from what its connector sends.
	Maps []MapConfig `koanf:"maps"`
	// Dimensions has the names of the world's dimensions, where they differ from what its connector
	// sends.
	Dimensions []DimensionConfig `koanf:"dimensions"`
	// Layers has the names and colours of the world's layers, where they differ from what its
	// connector sends.
	Layers []LayerConfig `koanf:"layers"`
}

// MapConfig holds how visitors see one of a world's maps.
type MapConfig struct {
	// ID identifies the map, as in the connector's config.
	ID string `koanf:"id"`
	// Name is the map's name, as visitors see it, which is the connector's if it isn't set.
	Name string `koanf:"name"`
	// Accent is the colour of selected controls while the map's shown, which is the world's if it
	// isn't set.
	Accent string `koanf:"accent"`
}

// DimensionConfig holds the name of one of a world's dimensions.
type DimensionConfig struct {
	// ID identifies the dimension, e.g. "minecraft:the_nether".
	ID string `koanf:"id"`
	// Name is the dimension's name, as visitors see it.
	Name string `koanf:"name"`
}

// LayerConfig holds how visitors see one of a world's layers.
type LayerConfig struct {
	// ID identifies the layer, e.g. "seers-resource-zones:zones".
	ID string `koanf:"id"`
	// Name is the layer's name, as visitors see it, which is the connector's if it isn't set.
	Name string `koanf:"name"`
	// Colour is the layer's colour, e.g. "#4fa3e0", which is the connector's if it isn't set.
	Colour string `koanf:"colour"`
}

// Shown returns what visitors can see of the world's players.
func (c WorldConfig) Shown() status.Shown {
	return status.Shown{Players: orTrue(c.ShowPlayers), Stats: orTrue(c.ShowPlayerStats)}
}

// ShowsBanners returns whether visitors can see the world's named banners.
func (c WorldConfig) ShowsBanners() bool {
	return orTrue(c.ShowBanners)
}

// ShowsLayers returns whether visitors can see the world's layers.
func (c WorldConfig) ShowsLayers() bool {
	return orTrue(c.ShowLayers)
}

// Listing returns how visitors see the world's maps and layers.
func (c WorldConfig) Listing() world.Listing {
	maps := make(map[string]world.MapListing, len(c.Maps))
	for _, m := range c.Maps {
		maps[m.ID] = world.MapListing{Name: m.Name, Accent: strings.ToLower(m.Accent)}
	}
	names := make(map[string]string, len(c.Dimensions))
	for _, dimension := range c.Dimensions {
		names[dimension.ID] = dimension.Name
	}
	layers := make(map[string]world.LayerListing, len(c.Layers))
	for _, l := range c.Layers {
		layers[l.ID] = world.LayerListing{Name: l.Name, Colour: strings.ToLower(l.Colour)}
	}
	return world.Listing{Accent: strings.ToLower(c.Accent), Maps: maps, DimensionNames: names, Layers: layers}
}

// orTrue returns a setting, or true if it isn't set
func orTrue(setting *bool) bool {
	return setting == nil || *setting
}

// DefaultConfig returns the default configuration, which has no worlds.
func DefaultConfig() Config {
	return Config{
		HTTP:    HTTPConfig{Address: ":8080"},
		Logger:  LoggerConfig{Level: slog.LevelInfo},
		Storage: StorageConfig{Path: "data"},
		Worlds:  []WorldConfig{},
	}
}

// LoadConfig reads the config file at path over the defaults, then any environment variables over
// that, and fetches the secrets they refer to. There's no file if path is empty. Errors never
// include a world's key.
func LoadConfig(path string) (Config, error) {
	loaded := koanf.New(".")

	if path != "" {
		if err := loaded.Load(file.Provider(path), discreetYAML{yaml.Parser()}); err != nil {
			return Config{}, errslog.Wrap(err, "read "+path)
		}
	}

	err := loaded.Load(koanfenv.Provider(loaded.Delim(), koanfenv.Map{
		"SCRY_HTTP_ADDRESS": koanfenv.String("http.address"),
		"SCRY_LOGGER_LEVEL": koanfenv.String("logger.level"),
		"SCRY_STORAGE_PATH": koanfenv.String("storage.path"),
	}), nil)
	if err != nil {
		return Config{}, errslog.Wrap(err, "read environment variables")
	}

	secrets, err := koanfsecrets.NewProvider(context.Background(), loaded, fileSecrets{})
	if err != nil {
		return Config{}, errslog.Wrap(err, "set up secrets")
	}
	if err := loaded.Load(secrets, nil, koanfsecrets.WithReplace()); err != nil {
		return Config{}, errslog.Wrap(withFileReason(err), "fetch secrets")
	}

	config := DefaultConfig()
	if err := unmarshalStrictly(loaded, &config); err != nil {
		return Config{}, err
	}
	if err := checkWorlds(config.Worlds); err != nil {
		return Config{}, err
	}
	return config, nil
}

// checkWorlds returns an error for the first world that can't be used. Errors never include a key.
func checkWorlds(worlds []WorldConfig) error {
	ids := map[string]bool{}
	keys := map[string]bool{}
	for i, world := range worlds {
		if err := checkWorld(i, world); err != nil {
			return err
		}
		if ids[world.ID] {
			return fmt.Errorf("two worlds have the id %q", world.ID)
		}
		if world.Key != "" && keys[world.Key] {
			return fmt.Errorf("world %q has the same key as another world", world.ID)
		}
		ids[world.ID] = true
		keys[world.Key] = true
	}
	return nil
}

// checkWorld returns an error if a world's settings can't be used. Errors never include its key.
func checkWorld(i int, world WorldConfig) error {
	switch {
	case !worldID.MatchString(world.ID):
		return fmt.Errorf("worlds[%d] needs an id, with only a to z, 0 to 9, - and _ in it", i)
	case world.Name == "":
		return fmt.Errorf("world %q needs a name", world.ID)
	case world.Key == "" && !world.Archived:
		return fmt.Errorf("world %q needs a key, the same as in its connector's config", world.ID)
	case world.Key != "" && !connectorKey.MatchString(world.Key):
		return fmt.Errorf("world %q's key can't have spaces in it, or anything that isn't ASCII", world.ID)
	case world.Accent != "" && !colour.MatchString(world.Accent):
		return fmt.Errorf("world %q's accent should be a colour like #a4cc87", world.ID)
	}
	if err := checkMaps(world); err != nil {
		return err
	}
	if err := checkDimensions(world); err != nil {
		return err
	}
	return checkLayers(world)
}

// checkMaps returns an error for the first of a world's maps that can't be used
func checkMaps(world WorldConfig) error {
	ids := map[string]bool{}
	for i, m := range world.Maps {
		switch {
		case !worldID.MatchString(m.ID):
			return fmt.Errorf("world %q's maps[%d] needs an id, the same as in its connector's config", world.ID, i)
		case ids[m.ID]:
			return fmt.Errorf("world %q has two maps with the id %q", world.ID, m.ID)
		case m.Accent != "" && !colour.MatchString(m.Accent):
			return fmt.Errorf("world %q's map %q has an accent that isn't a colour like #a4cc87", world.ID, m.ID)
		}
		ids[m.ID] = true
	}
	return nil
}

// checkDimensions returns an error for the first of a world's dimensions that can't be used
func checkDimensions(world WorldConfig) error {
	ids := map[string]bool{}
	for i, dimension := range world.Dimensions {
		switch {
		case !gameID.MatchString(dimension.ID):
			return fmt.Errorf("world %q's dimensions[%d] needs an id, like minecraft:the_nether", world.ID, i)
		case ids[dimension.ID]:
			return fmt.Errorf("world %q has two dimensions with the id %q", world.ID, dimension.ID)
		case dimension.Name == "":
			return fmt.Errorf("world %q's dimension %q needs a name", world.ID, dimension.ID)
		}
		ids[dimension.ID] = true
	}
	return nil
}

// checkLayers returns an error for the first of a world's layers that can't be used
func checkLayers(world WorldConfig) error {
	ids := map[string]bool{}
	for i, l := range world.Layers {
		switch {
		case !gameID.MatchString(l.ID):
			return fmt.Errorf("world %q's layers[%d] needs an id, like seers-resource-zones:zones", world.ID, i)
		case ids[l.ID]:
			return fmt.Errorf("world %q has two layers with the id %q", world.ID, l.ID)
		case l.Name != "" && !layer.IsText(l.Name, layer.MaxNameLength):
			return fmt.Errorf("world %q's layer %q has a name that's blank, or longer than %d characters",
				world.ID, l.ID, layer.MaxNameLength)
		case l.Colour != "" && !colour.MatchString(l.Colour):
			return fmt.Errorf("world %q's layer %q has a colour that isn't like #4fa3e0", world.ID, l.ID)
		}
		ids[l.ID] = true
	}
	return nil
}

// unmarshalStrictly rejects settings that don't exist, and any of the wrong type. Koanf would
// otherwise turn a number into a string, so a key of 0123 would become "83".
func unmarshalStrictly(loaded *koanf.Koanf, config *Config) error {
	var found mapstructure.Metadata
	err := loaded.UnmarshalWithConf("", config, koanf.UnmarshalConf{
		DecoderConfig: &mapstructure.DecoderConfig{
			DecodeHook: mapstructure.TextUnmarshallerHookFunc(),
			Metadata:   &found,
		},
	})
	if err != nil {
		return err
	}
	if len(found.Unused) > 0 {
		// Doesn't say which, as one could be a key that's been put in the wrong place
		return errors.New("there's a setting that doesn't exist, so compare yours with config.dist.yml")
	}
	return nil
}

// withFileReason adds why a secret's file couldn't be read, e.g. that there isn't one. Errors from
// fetching secrets normally leave that out, as it can have the secret in it.
func withFileReason(err error) error {
	if pathErr, ok := errors.AsType[*fs.PathError](err); ok {
		return errslog.Wrap(pathErr.Err, err.Error())
	}
	return err
}

// discreetYAML only says where a file is wrong, as YAML's own errors can have secrets from the file
// in them.
type discreetYAML struct {
	koanf.Parser
}

func (d discreetYAML) Unmarshal(data []byte) (map[string]any, error) {
	settings, err := d.Parser.Unmarshal(data)
	if err == nil {
		return settings, nil
	}
	if line := yamlLine.FindString(err.Error()); line != "" {
		return nil, errors.New("it isn't valid YAML on " + line)
	}
	return nil, errors.New("it isn't valid YAML")
}

// fileSecrets resolves secrets that are each in a file of their own, as Docker's are.
type fileSecrets struct{}

func (fileSecrets) Name() string {
	return "file"
}

func (fileSecrets) Resolve(_ context.Context, path string) (any, error) {
	secret, err := os.ReadFile(path) //nolint:gosec // The path is from the owner's own config
	if err != nil {
		return nil, err
	}
	return strings.TrimSpace(string(secret)), nil
}
