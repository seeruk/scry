package internal

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"path"
	"time"

	"github.com/lmittmann/tint"
	"github.com/seeruk/go-daemon"
	"github.com/seeruk/go-daemon/httpdaemon"
	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/connector"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/visitor"
	"github.com/seeruk/scry/service/internal/world"
	"github.com/seeruk/scry/service/web"
	"golang.org/x/term"
)

// Container makes the service's dependencies from its configuration. It exits the process if one
// can't be made.
type Container struct {
	config Config

	httpServerRoutine *httpdaemon.Routine
	logger            *slog.Logger
	storageFolder     *storage.Folder
	worlds            *world.List
}

// NewContainer returns a container that makes dependencies from config.
func NewContainer(config Config) *Container {
	return &Container{config: config}
}

// HTTPServerRoutine returns the singleton routine that runs the HTTP server.
func (c *Container) HTTPServerRoutine() *httpdaemon.Routine {
	if c.httpServerRoutine == nil {
		server := &http.Server{
			Addr:              c.config.HTTP.Address,
			Handler:           c.Handler(),
			ErrorLog:          slog.NewLogLogger(c.Logger().Handler(), slog.LevelWarn),
			ReadHeaderTimeout: 10 * time.Second,
			// Long enough for an asset pack with big textures, on a slow connection
			ReadTimeout:  10 * time.Minute,
			WriteTimeout: 10 * time.Minute,
			IdleTimeout:  2 * time.Minute,
		}
		// Pages' streams of events would keep the HTTP server waiting for them to finish otherwise
		server.RegisterOnShutdown(c.closeChanges)
		c.httpServerRoutine = httpdaemon.NewRoutine(
			server,
			httpdaemon.OnServe(func(listener net.Listener, _ *http.Server) {
				slog.Info("started HTTP server", "address", listener.Addr().String())
			}),
			httpdaemon.OnStop(func(_ net.Listener, _ *http.Server, err error) {
				if err != nil && !errors.Is(err, context.Canceled) {
					slog.Error("HTTP server failed", "error", err)
					return
				}
				slog.Info("stopped HTTP server")
			}),
		)
	}
	return c.httpServerRoutine
}

// Handler returns the handler for every HTTP request.
func (c *Container) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/connector/", connector.NewHandler(c.Worlds()))
	mux.Handle("/", visitor.NewHandler(c.Worlds(), web.Page()))
	return mux
}

// Logger returns the singleton logger.
func (c *Container) Logger() *slog.Logger {
	if c.logger == nil {
		c.logger = slog.New(errslog.NewHandler(c.logHandler()))
	}
	return c.logger
}

// Routines returns every routine that runs while the service does: its HTTP server, and each
// world's relief builder.
func (c *Container) Routines() []daemon.Routine {
	routines := []daemon.Routine{c.HTTPServerRoutine()}
	for _, each := range c.Worlds().All() {
		routines = append(routines, each.ReliefBuilder)
	}
	return routines
}

// StorageFolder returns the singleton folder that everything's stored in, laid out as this version
// of the service lays it out.
func (c *Container) StorageFolder() *storage.Folder {
	if c.storageFolder == nil {
		folder, err := storage.OpenFolder(c.config.Storage.Path)
		if err != nil {
			c.fatal("couldn't open the storage folder", err)
		}
		if err := storage.PrepareLayout(folder); err != nil {
			c.fatal("couldn't use the storage folder", err)
		}
		c.storageFolder = folder
	}
	return c.storageFolder
}

// Worlds returns the singleton list of worlds in the config, each with its own folder in the
// storage folder.
func (c *Container) Worlds() *world.List {
	if c.worlds == nil {
		worlds := make([]*world.World, 0, len(c.config.Worlds))
		for _, config := range c.config.Worlds {
			folder, err := c.StorageFolder().OpenFolder(path.Join("worlds", config.ID))
			if err != nil {
				c.fatal("couldn't open a world's folder", errslog.Wrap(err, "open folder", "world", config.ID))
			}
			worlds = append(worlds, world.New(
				config.ID, config.Name, config.Key, config.Archived, config.Shown(), config.ShowsBanners(),
				config.ShowsLayers(), config.Listing(), folder,
			))
		}
		if len(worlds) == 0 {
			c.Logger().Warn("there are no worlds in the config, so nothing can be sent or seen")
		}
		c.worlds = world.NewList(worlds...)
	}
	return c.worlds
}

// closeChanges stops every world's changes being sent to pages.
func (c *Container) closeChanges() {
	for _, each := range c.Worlds().All() {
		each.Changes.Close()
	}
}

// logHandler returns a handler that's easy to read in a terminal, or JSON anywhere else.
func (c *Container) logHandler() slog.Handler {
	if term.IsTerminal(int(os.Stderr.Fd())) {
		return tint.NewTextHandler(os.Stderr, &tint.Options{Level: c.config.Logger.Level})
	}
	return slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: c.config.Logger.Level})
}

func (c *Container) fatal(message string, err error) {
	c.Logger().Error(message, "error", err)
	os.Exit(1)
}
