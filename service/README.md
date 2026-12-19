# Scry's service

Stores what the [connector](../connector) sends, and serves the maps, with the page to see them on.

## Running it

The page is built into the service, so build that first, in `web/`. It needs
[Node.js](https://nodejs.org) 26:

```sh
npm ci
npm run build
```

Copy `config.dist.yml` to `config.yml`, add a world to it with a key for its connector, then run
this, and open `http://localhost:8080`:

```sh
go run ./cmd/scryd
```

Set the world's ID and key in the connector's config, and the service's address, e.g.
`http://localhost:8080`. The connector then sends the maps in its config when the Minecraft server
starts, which are the Overworld, the Nether, and the End to begin with.

Use `-config` for a config file that's somewhere else. These environment variables are used over
what's in the file, or instead of one with `-config=`:

| Variable | Setting |
| --- | --- |
| `SCRY_HTTP_ADDRESS` | `http.address` |
| `SCRY_LOGGER_LEVEL` | `logger.level` |
| `SCRY_STORAGE_PATH` | `storage.path` |

## Building it

It needs [Go](https://go.dev) 1.27 or newer. Build the page first, as above, then build `scryd` with
Scry's version. Set `GOOS` and `GOARCH` for another kind of machine, e.g. `linux` and `amd64` for
most Linux servers:

```sh
GOOS=linux GOARCH=amd64 go build -ldflags "-X main.version=$(cat ../VERSION)" -o scryd ./cmd/scryd
```

That makes `scryd`, which is everything the service needs, in one file. `tools/build-scryd.sh`
builds it for every kind of machine that's released, in archives, as releases have it.
`Dockerfile` makes the container image from those archives' `scryd` for Linux.

## Working on the page

Run `npm run dev` in `web/`, with the service running too. It serves the page on
`http://localhost:5173`, and shows changes as you make them. It gets maps from the service at
`http://127.0.0.1:8080`, or at `SCRY_SERVICE` if that's set.

To see every block, and scenes for fluids, biomes, light, named banners, and mods' areas, run
`connector/test-worlds/make.sh` from the top of the repo. It makes test worlds, then says how to
serve them.

## Storage

The storage folder has `store.json`, with the version of how the folder is laid out, so a newer
service can tell what to move. Each world is in a folder of its own, e.g. `worlds/cubic-oasis-2`,
and the paths below are in it.

Each [tile](../GLOSSARY.md#maps) is a file, e.g. `maps/overworld/r.-1.0/t.-4.3.gz` is the one at -4
and 3, in the same region as `r.-1.0.mca`. They're in the same
[format](../docs/chunk-format.md) as the connector sends, and browsers get them as they are.

Each level of reliefs, which maps are drawn from when they're zoomed out, is in a folder of its own,
e.g. `maps/overworld/reliefs/0/-4/3.gz` is the tile's. They're made from the tiles, as
[their format](../docs/relief-format.md) says.

What maps are drawn with is in `asset-pack.zip` and `biomes.json`. The connector sends both when the
Minecraft server starts, but only makes an asset pack once you've accepted the Minecraft EULA in its
config. You can also put one there that you've
[made yourself](../docs/asset-pack.md#making-one-yourself).

Which maps visitors can see is in `maps.json`, which the connector sends when the Minecraft server
starts. A map that's been taken out of its config keeps its folder, in case it's put back, so the
service warns about it then. Delete its folder if it isn't needed. A world that's been taken out of
the service's config keeps its folder too.

Each map's named banners are in `banners.json` in its folder. They're sent with the chunks they're
in, so importing the map again finds them again. Other mods' layers are in the world's
`layers.json`, which the connector sends when the Minecraft server starts, and whenever a mod
changes them.

Each world's status, with the time on the Minecraft server's clocks and its players, is only kept
in memory, as the connector sends it every second. Players' faces are kept in `faces`, which can be
deleted at any time, as they're made again from players' skins.

To start a map again, delete its folder, then run `/scry import <map>` on the Minecraft server, e.g.
`/scry import nether`. `/scry import` on its own imports every map again.

A world's save can always rebuild its maps, but an archived world's has to be run on a server again
to do it. Back up the storage folder too, as it's the only copy of an archived world's maps that
can be seen without one.

## Licence

[AGPL 3.0](LICENSE)
