package internal

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"time"

	"github.com/lmittmann/tint"
	"github.com/seeruk/go-daemon/httpdaemon"
	"github.com/seeruk/go-errslog"
	"github.com/seeruk/scry/service/internal/clock"
	"github.com/seeruk/scry/service/internal/connector"
	"github.com/seeruk/scry/service/internal/looks"
	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/relief"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/seeruk/scry/service/internal/visitor"
	"github.com/seeruk/scry/service/web"
	"golang.org/x/term"
)

// Container makes the service's dependencies from its configuration. It exits the process if one
// can't be made.
type Container struct {
	config Config

	clockStore        *clock.Store
	httpServerRoutine *httpdaemon.Routine
	logger            *slog.Logger
	looksStore        *looks.Store
	mapList           *maplist.Store
	reliefBuilder     *relief.Builder
	reliefStore       *relief.Store
	storageFolder     *storage.Folder
	tileStore         *tile.Store
}

// NewContainer returns a container that makes dependencies from config.
func NewContainer(config Config) *Container {
	return &Container{config: config}
}

// ClockStore returns the singleton store of the times on the server's clocks.
func (c *Container) ClockStore() *clock.Store {
	if c.clockStore == nil {
		c.clockStore = clock.NewStore()
	}
	return c.clockStore
}

// HTTPServerRoutine returns the singleton routine that runs the HTTP server.
func (c *Container) HTTPServerRoutine() *httpdaemon.Routine {
	if c.httpServerRoutine == nil {
		c.httpServerRoutine = httpdaemon.NewRoutine(
			&http.Server{
				Addr:              c.config.HTTP.Address,
				Handler:           c.Handler(),
				ErrorLog:          slog.NewLogLogger(c.Logger().Handler(), slog.LevelWarn),
				ReadHeaderTimeout: 10 * time.Second,
				// Long enough for an asset pack with big textures, on a slow connection
				ReadTimeout:  10 * time.Minute,
				WriteTimeout: 10 * time.Minute,
				IdleTimeout:  2 * time.Minute,
			},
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
	mux.Handle("/connector/", connector.NewHandler(
		c.config.Connector.Key, c.ClockStore(), c.MapList(), c.TileStore(), c.LooksStore(), c.ReliefBuilder(),
	))
	mux.Handle("/", visitor.NewHandler(
		c.ClockStore(), c.MapList(), c.TileStore(), c.ReliefStore(), c.LooksStore(), web.Page(),
	))
	return mux
}

// Logger returns the singleton logger.
func (c *Container) Logger() *slog.Logger {
	if c.logger == nil {
		c.logger = slog.New(errslog.NewHandler(c.logHandler()))
	}
	return c.logger
}

// LooksStore returns the singleton store of what maps are drawn with.
func (c *Container) LooksStore() *looks.Store {
	if c.looksStore == nil {
		c.looksStore = looks.NewStore(c.StorageFolder())
	}
	return c.looksStore
}

// MapList returns the singleton list of maps that visitors can see.
func (c *Container) MapList() *maplist.Store {
	if c.mapList == nil {
		c.mapList = maplist.NewStore(c.StorageFolder())
	}
	return c.mapList
}

// ReliefBuilder returns the singleton routine that builds reliefs.
func (c *Container) ReliefBuilder() *relief.Builder {
	if c.reliefBuilder == nil {
		c.reliefBuilder = relief.NewBuilder(c.TileStore(), c.LooksStore(), c.ReliefStore(), c.StorageFolder())
	}
	return c.reliefBuilder
}

// ReliefStore returns the singleton store of reliefs.
func (c *Container) ReliefStore() *relief.Store {
	if c.reliefStore == nil {
		c.reliefStore = relief.NewStore(c.StorageFolder())
	}
	return c.reliefStore
}

// StorageFolder returns the singleton folder that everything's stored in.
func (c *Container) StorageFolder() *storage.Folder {
	if c.storageFolder == nil {
		folder, err := storage.OpenFolder(c.config.Storage.Path)
		if err != nil {
			c.fatal("couldn't open the storage folder", err)
		}
		c.storageFolder = folder
	}
	return c.storageFolder
}

// TileStore returns the singleton store of tiles.
func (c *Container) TileStore() *tile.Store {
	if c.tileStore == nil {
		c.tileStore = tile.NewStore(c.StorageFolder())
	}
	return c.tileStore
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
