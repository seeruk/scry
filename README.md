# Scry

Live web maps of your Minecraft server, drawn in the browser to look like the game. Scry is free,
open source, and made to be light on your server, with very little to store.

## How it works

- The **connector** is a mod that runs on your Minecraft server, and sends what can be seen on
  your maps.
- The **service** stores it, and serves the maps. It can be on the same machine, or another.
- The **browser** draws the maps, from above or at an angle.

Blocks that can't be seen never leave your server, so ores, caves, and sealed bases stay secret.

You run all of it yourself. Scry doesn't come with any of Minecraft's textures or models. Once
you've accepted the [Minecraft EULA](https://www.minecraft.net/en-us/eula) in its config, it
downloads the game from Mojang, and makes what it needs on your own machine.

## Docs

- [docs/hosting.md](docs/hosting.md) says how to set Scry up for a Minecraft server.
- [GLOSSARY.md](GLOSSARY.md) has what our words mean.
- [docs/asset-pack.md](docs/asset-pack.md) describes what maps are drawn with.
- [docs/chunk-format.md](docs/chunk-format.md) describes what the connector sends to the service,
  and how it's stored.
- [docs/relief-format.md](docs/relief-format.md) describes how the maps are drawn when they're
  zoomed out.
- [docs/status-format.md](docs/status-format.md) describes what's live on a server, e.g. its
  players, as it's sent to the service and on to pages.
- [docs/adr/](docs/adr) has the decisions behind Scry, and why we made them.
- [TODO.md](TODO.md) has what's next.

## Licences

Everything in `connector/` is under the [MPL 2.0](connector/LICENSE), and everything in `service/`
is under the [AGPL 3.0](service/LICENSE).

NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
