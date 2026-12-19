package internal

import (
	"bytes"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/status"
	"github.com/seeruk/scry/service/internal/world"
	"github.com/shoenig/test/must"
)

func TestLoadConfig(t *testing.T) {
	t.Run("should have the same defaults in the shipped file", func(t *testing.T) {
		config, err := LoadConfig("../config.dist.yml")
		must.NoError(t, err)
		must.Eq(t, DefaultConfig(), config)
	})

	t.Run("should only use environment variables without a path", func(t *testing.T) {
		t.Setenv("SCRY_HTTP_ADDRESS", "127.0.0.1:1234")

		config, err := LoadConfig("")
		must.NoError(t, err)
		must.Eq(t, "127.0.0.1:1234", config.HTTP.Address)
	})

	t.Run("should return an error if the file is missing", func(t *testing.T) {
		_, err := LoadConfig(filepath.Join(t.TempDir(), "config.yml"))
		must.ErrorIs(t, err, os.ErrNotExist)
	})

	t.Run("should use environment variables over the file", func(t *testing.T) {
		t.Setenv("SCRY_HTTP_ADDRESS", "127.0.0.1:1234")
		t.Setenv("SCRY_LOGGER_LEVEL", "debug")

		config, err := LoadConfig(writeConfig(t, "{http: {address: ':1'}}"))
		must.NoError(t, err)
		must.Eq(t, "127.0.0.1:1234", config.HTTP.Address)
		must.Eq(t, slog.LevelDebug, config.Logger.Level)
	})

	t.Run("should read worlds in order, with archived ones that have no key", func(t *testing.T) {
		config, err := LoadConfig(writeConfig(t,
			"worlds: [{id: two, name: Two, key: two-key}, {id: one, name: One, archived: true}]"))
		must.NoError(t, err)
		must.Eq(t, []WorldConfig{
			{ID: "two", Name: "Two", Key: "two-key"},
			{ID: "one", Name: "One", Archived: true},
		}, config.Worlds)
	})

	t.Run("should show players and their stats unless they're turned off", func(t *testing.T) {
		config, err := LoadConfig(writeConfig(t, "worlds: ["+
			"{id: one, name: One, key: one-key}, "+
			"{id: two, name: Two, key: two-key, show_player_stats: false}, "+
			"{id: three, name: Three, key: three-key, show_players: false}]"))
		must.NoError(t, err)
		must.Eq(t, status.Shown{Players: true, Stats: true}, config.Worlds[0].Shown())
		must.Eq(t, status.Shown{Players: true, Stats: false}, config.Worlds[1].Shown())
		must.Eq(t, status.Shown{Players: false, Stats: true}, config.Worlds[2].Shown())
	})

	t.Run("should show banners unless they're turned off", func(t *testing.T) {
		config, err := LoadConfig(writeConfig(t, "worlds: ["+
			"{id: one, name: One, key: one-key}, "+
			"{id: two, name: Two, key: two-key, show_banners: false}]"))
		must.NoError(t, err)
		must.True(t, config.Worlds[0].ShowsBanners())
		must.False(t, config.Worlds[1].ShowsBanners())
	})

	t.Run("should show layers unless they're turned off", func(t *testing.T) {
		config, err := LoadConfig(writeConfig(t, "worlds: ["+
			"{id: one, name: One, key: one-key}, "+
			"{id: two, name: Two, key: two-key, show_layers: false}]"))
		must.NoError(t, err)
		must.True(t, config.Worlds[0].ShowsLayers())
		must.False(t, config.Worlds[1].ShowsLayers())
	})

	t.Run("should list a world's maps as its config says", func(t *testing.T) {
		config, err := LoadConfig(writeConfig(t, "worlds: [{id: one, name: One, key: one-key, accent: '#A4CC87', "+
			"maps: [{id: nether, name: The Nether, accent: '#d97878'}, {id: end, name: The End}], "+
			"dimensions: [{id: aether:the_aether, name: The Aether}], "+
			"layers: [{id: 'seers-resource-zones:zones', name: Mining zones, colour: '#4FA3E0'}, {id: 'a:b', name: B}]}]"))
		must.NoError(t, err)
		must.Eq(t, world.Listing{
			Accent: "#a4cc87",
			Maps: map[string]world.MapListing{
				"nether": {Name: "The Nether", Accent: "#d97878"},
				"end":    {Name: "The End"},
			},
			DimensionNames: map[string]string{"aether:the_aether": "The Aether"},
			Layers: map[string]world.LayerListing{
				"seers-resource-zones:zones": {Name: "Mining zones", Colour: "#4fa3e0"},
				"a:b":                        {Name: "B"},
			},
		}, config.Worlds[0].Listing())
	})

	t.Run("should read a world's key from its own file", func(t *testing.T) {
		keyFile := filepath.Join(t.TempDir(), "key")
		must.NoError(t, os.WriteFile(keyFile, []byte("test-key\n"), 0o600))

		config, err := LoadConfig(writeConfig(t, "worlds: [{id: one, name: One, key: 'secret://file/"+keyFile+"'}]"))
		must.NoError(t, err)
		must.Eq(t, "test-key", config.Worlds[0].Key)
	})

	t.Run("should refuse worlds that can't be used", func(t *testing.T) {
		tests := map[string]string{
			"no ID":            "worlds: [{name: One, key: test-key}]",
			"unsafe ID":        "worlds: [{id: ../one, name: One, key: test-key}]",
			"no name":          "worlds: [{id: one, key: test-key}]",
			"no key":           "worlds: [{id: one, name: One}]",
			"the same ID":      "worlds: [{id: one, name: One, key: test-key}, {id: one, name: Two, key: two-key}]",
			"unknown setting":  "worlds: [{id: one, name: One, key: test-key, colour: red}]",
			"archived is text": "worlds: [{id: one, name: One, archived: 'yes'}]",
			"accent is a name": "worlds: [{id: one, name: One, key: test-key, accent: green}]",
			"map with no ID":   "worlds: [{id: one, name: One, key: test-key, maps: [{name: Nether}]}]",
			"the same map":     "worlds: [{id: one, name: One, key: test-key, maps: [{id: end}, {id: end}]}]",
			"map accent is short": "worlds: [{id: one, name: One, key: test-key, " +
				"maps: [{id: end, accent: '#fff'}]}]",
			"dimension ID": "worlds: [{id: one, name: One, key: test-key, " +
				"dimensions: [{id: the_aether, name: The Aether}]}]",
			"the same dimension": "worlds: [{id: one, name: One, key: test-key, " +
				"dimensions: [{id: 'a:b', name: B}, {id: 'a:b', name: C}]}]",
			"unnamed dimension": "worlds: [{id: one, name: One, key: test-key, dimensions: [{id: 'a:b'}]}]",
			"layer ID":          "worlds: [{id: one, name: One, key: test-key, layers: [{id: zones, name: Zones}]}]",
			"the same layer": "worlds: [{id: one, name: One, key: test-key, " +
				"layers: [{id: 'a:b', name: B}, {id: 'a:b', name: C}]}]",
			"layer name is too long": "worlds: [{id: one, name: One, key: test-key, " +
				"layers: [{id: 'a:b', name: '" + strings.Repeat("a", 51) + "'}]}]",
			"layer colour is a name": "worlds: [{id: one, name: One, key: test-key, " +
				"layers: [{id: 'a:b', colour: blue}]}]",
		}

		for name, contents := range tests {
			t.Run(name, func(t *testing.T) {
				_, err := LoadConfig(writeConfig(t, contents))
				must.Error(t, err)
			})
		}
	})

	t.Run("should refuse mistakes without logging the key", func(t *testing.T) {
		tests := map[string]string{
			"key is an alias":      "worlds: [{id: one, name: One, key: *K5551234}]",
			"key has a tag":        "worlds: [{id: one, name: One, key: !!int K5551234}]",
			"key as a setting":     "worlds: [{id: one, name: One, K5551234: 1}]",
			"key as a section":     "K5551234: {key: 1}",
			"dots in a setting":    "worlds: [{id: one, name: One, K5551234.a: 1}]",
			"only the key":         "K5551234",
			"spaces in the key":    "worlds: [{id: one, name: One, key: 'K 5551234'}]",
			"key is a number":      "worlds: [{id: one, name: One, key: 5551234}]",
			"key is a list":        "worlds: [{id: one, name: One, key: [5551234]}]",
			"no space":             "worlds:\n  - id: one\n    name: One\n    key:5551234",
			"broken YAML":          "worlds: [{id: one, name: One, key: 5551234: 5551234}]",
			"the same key":         "worlds: [{id: one, name: One, key: K5551234}, {id: two, name: Two, key: K5551234}]",
			"missing key file":     "worlds: [{id: one, name: One, key: 'secret://file//5551234'}]",
			"unknown secret":       "worlds: [{id: one, name: One, key: 'secret://5551234'}]",
			"setting as a section": "worlds: [{id: one, name: One, key: {5551234: 1}}]",
			"tab in front of it":   "worlds:\n\t- {id: one, name: One, key: 5551234}",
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
