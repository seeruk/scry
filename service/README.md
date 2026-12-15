# Scry's service

Stores what the [connector](../connector) sends, and serves the maps, with the page to see them on.

## Running it

The page is built into the service, so build that first, in `web/`. It needs
[Node.js](https://nodejs.org) 22.12 or newer:

```sh
npm ci
npm run build
```

Copy `config.dist.yml` to `config.yml`, set the connector's key in it, then run this, and open
`http://localhost:8080`:

```sh
go run ./cmd/scryd
```

Set the same key in the connector's config, and the service's address, e.g. `http://localhost:8080`.
The connector then sends the maps in its config when the Minecraft server starts, which are the
Overworld, the Nether, and the End to begin with.

Use `-config` for a config file that's somewhere else. These environment variables are used over
what's in the file, or instead of one with `-config=`:

| Variable | Setting |
| --- | --- |
| `SCRY_CONNECTOR_KEY` | `connector.key` |
| `SCRY_HTTP_ADDRESS` | `http.address` |
| `SCRY_LOGGER_LEVEL` | `logger.level` |
| `SCRY_STORAGE_PATH` | `storage.path` |

## Working on the page

Run `npm run dev` in `web/`, with the service running too. It serves the page on
`http://localhost:5173`, and shows changes as you make them. It gets maps from the service at
`http://127.0.0.1:8080`, or at `SCRY_SERVICE` if that's set.

To see every block, and scenes for fluids, biomes, and light, run `connector/test-worlds/make.sh`
from the top of the repo. It makes test worlds, then says how to serve them.

## Storage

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
service warns about it then. Delete its folder if it isn't needed.

The time on the Minecraft server's clocks is only kept in memory, as the connector sends it at least
once a minute.

To start a map again, delete its folder, then run `/scry import <map>` on the Minecraft server, e.g.
`/scry import nether`. `/scry import` on its own imports every map again.

## Licence

[AGPL 3.0](LICENSE)
