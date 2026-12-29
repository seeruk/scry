// Command scryd is the service that stores and serves maps.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"runtime/debug"
	"time"

	"github.com/seeruk/go-daemon"
	"github.com/seeruk/scry/service/internal"
	"github.com/seeruk/scry/service/internal/connector"
)

const gracePeriod = 10 * time.Second

// version is Scry's version (see ADR 0020), set when it's built with
// `-ldflags "-X main.version=$(cat ../VERSION)"`
var version string

func main() {
	configPath := flag.String("config", "config.yml", "path to the config file, or empty to only use environment variables")
	printVersion := flag.Bool("version", false, "print the version, and stop")
	printFormats := flag.Bool("formats", false, "print the supported connector format versions as JSON, and stop")
	flag.Parse()

	if *printVersion {
		fmt.Println(fullVersion())
		return
	}
	if *printFormats {
		// A map of integers cannot fail to encode
		data, _ := json.Marshal(connector.Formats())
		fmt.Println(string(data))
		return
	}

	config, err := internal.LoadConfig(*configPath)
	if err != nil {
		// Whoever's setting it up has to read this, so it's not logged with the rest, as JSON
		fmt.Fprintln(os.Stderr, "Couldn't load the config:", err)
		os.Exit(1)
	}

	container := internal.NewContainer(config)
	slog.SetDefault(container.Logger())
	slog.Info("starting Scry", "version", fullVersion())

	err = daemon.RunE(gracePeriod, container.Routines()...)
	if err != nil {
		slog.Error("stopped because of an error", "error", err)
		os.Exit(1)
	}
}

// fullVersion returns Scry's version, or "dev" and the commit it was built from if it wasn't set
func fullVersion() string {
	if version != "" {
		return version
	}
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return "dev"
	}
	for _, setting := range info.Settings {
		if setting.Key == "vcs.revision" {
			return "dev (" + setting.Value[:min(len(setting.Value), 12)] + ")"
		}
	}
	return "dev"
}
