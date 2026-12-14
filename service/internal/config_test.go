package internal

import (
	"bytes"
	"log/slog"
	"os"
	"path/filepath"
	"testing"

	"github.com/seeruk/go-errslog"
	"github.com/shoenig/test/must"
)

func TestLoadConfig(t *testing.T) {
	t.Run("should have the same defaults in the shipped file", func(t *testing.T) {
		t.Setenv("SCRY_CONNECTOR_KEY", "test-key")
		want := DefaultConfig()
		want.Connector.Key = "test-key"

		config, err := LoadConfig("../config.dist.yml")
		must.NoError(t, err)
		must.Eq(t, want, config)
	})

	t.Run("should only use environment variables without a path", func(t *testing.T) {
		t.Setenv("SCRY_CONNECTOR_KEY", "test-key")

		config, err := LoadConfig("")
		must.NoError(t, err)
		must.Eq(t, "test-key", config.Connector.Key)
	})

	t.Run("should return an error if the file is missing", func(t *testing.T) {
		t.Setenv("SCRY_CONNECTOR_KEY", "test-key")

		_, err := LoadConfig(filepath.Join(t.TempDir(), "config.yml"))
		must.ErrorIs(t, err, os.ErrNotExist)
	})

	t.Run("should use environment variables over the file", func(t *testing.T) {
		t.Setenv("SCRY_HTTP_ADDRESS", "127.0.0.1:1234")
		t.Setenv("SCRY_LOGGER_LEVEL", "debug")

		config, err := LoadConfig(writeConfig(t, "{connector: {key: test-key}, http: {address: ':1'}}"))
		must.NoError(t, err)
		must.Eq(t, "127.0.0.1:1234", config.HTTP.Address)
		must.Eq(t, slog.LevelDebug, config.Logger.Level)
	})

	t.Run("should read a key from its own file", func(t *testing.T) {
		keyFile := filepath.Join(t.TempDir(), "key")
		must.NoError(t, os.WriteFile(keyFile, []byte("test-key\n"), 0o600))

		config, err := LoadConfig(writeConfig(t, "connector: {key: 'secret://file/"+keyFile+"'}"))
		must.NoError(t, err)
		must.Eq(t, "test-key", config.Connector.Key)
	})

	t.Run("should refuse mistakes without logging the key", func(t *testing.T) {
		tests := map[string]string{
			"key is an alias":      "connector: {key: *K5551234}",
			"key has a tag":        "connector: {key: !!int K5551234}",
			"key as a setting":     "connector:\n  K5551234:",
			"key as a section":     "K5551234: {key: 1}",
			"dots in a setting":    "connector: {K5551234.a: 1}",
			"only the key":         "K5551234",
			"spaces in the key":    "connector: {key: 'K 5551234'}",
			"no key":               "http: {address: ':1'}",
			"key is a number":      "connector: {key: 5551234}",
			"key is a list":        "connector: {key: [5551234]}",
			"no space":             "connector:\n  key:5551234",
			"broken YAML":          "connector: {key: 5551234: 5551234}",
			"unknown setting":      "{connector: {key: '5551234'}, htpp: {address: ':1'}}",
			"wrong level":          "{connector: {key: '5551234'}, logger: {level: loud}}",
			"missing key file":     "connector: {key: 'secret://file//5551234'}",
			"unknown secret":       "connector: {key: 'secret://5551234'}",
			"setting as a section": "connector: {key: {5551234: 1}}",
			"tab in front of it":   "connector:\n\tkey: 5551234",
		}

		for name, contents := range tests {
			t.Run(name, func(t *testing.T) {
				_, err := LoadConfig(writeConfig(t, contents))
				must.Error(t, err)

				var logged bytes.Buffer
				slog.New(slog.NewTextHandler(&logged, nil)).Error("", errslog.Attr(err))
				must.StrNotContains(t, logged.String(), "5551234")
				must.StrNotContains(t, err.Error(), "5551234")
			})
		}
	})
}

func writeConfig(t *testing.T, contents string) string {
	t.Helper()

	path := filepath.Join(t.TempDir(), "config.yml")
	must.NoError(t, os.WriteFile(path, []byte(contents), 0o600))
	return path
}
