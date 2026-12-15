// Command scryd is the service that stores and serves maps.
package main

import (
	"flag"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/seeruk/go-daemon"
	"github.com/seeruk/scry/service/internal"
)

const gracePeriod = 10 * time.Second

func main() {
	configPath := flag.String("config", "config.yml", "path to the config file, or empty to only use environment variables")
	flag.Parse()

	config, err := internal.LoadConfig(*configPath)
	if err != nil {
		// Whoever's setting it up has to read this, so it's not logged with the rest, as JSON
		fmt.Fprintln(os.Stderr, "Couldn't load the config:", err)
		os.Exit(1)
	}

	container := internal.NewContainer(config)
	slog.SetDefault(container.Logger())

	err = daemon.RunE(gracePeriod,
		container.HTTPServerRoutine(),
		container.ReliefBuilder(),
	)
	if err != nil {
		slog.Error("stopped because of an error", "error", err)
		os.Exit(1)
	}
}
