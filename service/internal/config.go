// Package internal has the configuration and dependencies of the service.
package internal

import (
	"context"
	"errors"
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
)

var (
	// The connector only allows keys like this too, as they're sent in a header
	connectorKey = regexp.MustCompile(`^[!-~]+$`)
	yamlLine     = regexp.MustCompile(`line \d+`)
)

// Config holds all of the service's configuration.
type Config struct {
	Connector ConnectorConfig `koanf:"connector"`
	HTTP      HTTPConfig      `koanf:"http"`
	Logger    LoggerConfig    `koanf:"logger"`
	Storage   StorageConfig   `koanf:"storage"`
}

// ConnectorConfig holds configuration for receiving what the connector sends.
type ConnectorConfig struct {
	// Key is the secret that the connector is known by.
	Key string `koanf:"key"`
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

// DefaultConfig returns the default configuration, which has no key for the connector.
func DefaultConfig() Config {
	return Config{
		HTTP:    HTTPConfig{Address: ":8080"},
		Logger:  LoggerConfig{Level: slog.LevelInfo},
		Storage: StorageConfig{Path: "data"},
	}
}

// LoadConfig reads the config file at path over the defaults, then any environment variables over
// that, and fetches the secrets they refer to. There's no file if path is empty. Errors never
// include the connector's key.
func LoadConfig(path string) (Config, error) {
	loaded := koanf.New(".")

	if path != "" {
		if err := loaded.Load(file.Provider(path), discreetYAML{yaml.Parser()}); err != nil {
			return Config{}, errslog.Wrap(err, "read "+path)
		}
	}

	err := loaded.Load(koanfenv.Provider(loaded.Delim(), koanfenv.Map{
		"SCRY_CONNECTOR_KEY": koanfenv.String("connector.key"),
		"SCRY_HTTP_ADDRESS":  koanfenv.String("http.address"),
		"SCRY_LOGGER_LEVEL":  koanfenv.String("logger.level"),
		"SCRY_STORAGE_PATH":  koanfenv.String("storage.path"),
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
	if config.Connector.Key == "" {
		return Config{}, errors.New("connector.key must be set, to the same key as in the connector's config")
	}
	if !connectorKey.MatchString(config.Connector.Key) {
		return Config{}, errors.New("connector.key can't have spaces in it, or anything that isn't ASCII")
	}
	return config, nil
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
