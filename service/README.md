# Scry's service

Stores what the [connector](../connector) sends, and serves the maps. So far, it only serves their
tiles, without a page to see them on.

## Running it

Copy `config.dist.yml` to `config.yml`, set the connector's key in it, then run:

```sh
go run ./cmd/scryd
```

Set the same key in the connector's config, and the service's address, e.g. `http://localhost:8080`.
The connector then sends the Overworld when the Minecraft server starts.

Use `-config` for a config file that's somewhere else. These environment variables are used over
what's in the file, or instead of one with `-config=`:

| Variable | Setting |
| --- | --- |
| `SCRY_CONNECTOR_KEY` | `connector.key` |
| `SCRY_HTTP_ADDRESS` | `http.address` |
| `SCRY_LOGGER_LEVEL` | `logger.level` |
| `SCRY_STORAGE_PATH` | `storage.path` |

## Storage

Each [tile](../GLOSSARY.md#maps) is a file, e.g. `maps/overworld/r.-1.0/t.-4.3.gz` is the one at -4
and 3, in the same region as `r.-1.0.mca`. They're in the same
[format](../docs/chunk-format.md) as the connector sends, and browsers get them as they are.

To start a map again, delete its folder, then run `/scry import` on the Minecraft server.

## Licence

[AGPL 3.0](LICENSE)
