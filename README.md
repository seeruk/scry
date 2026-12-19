# Scry

Live web maps of your Minecraft server, drawn in the browser to look like the game. Scry is free,
open source, and made to be light on your server, with very little to store.

**It's still being built, so there's nothing to install yet.**

## How it works

- The **connector** is a mod that runs on your Minecraft server, and sends what can be seen on
  your maps.
- The **service** stores it, and serves the maps. It can be on the same machine, or another.
- The **browser** draws the maps, from above, at an angle, or in 3D.

Blocks that can't be seen never leave your server, so ores, caves, and sealed bases stay secret.

You run all of it yourself. Scry doesn't come with any of Minecraft's textures or models. Once
you've accepted the [Minecraft EULA](https://www.minecraft.net/en-us/eula) in its config, it
downloads the game from Mojang, and makes what it needs on your own machine.

## Plan

The first version is for Fabric, and the newest version of the game:

1. Export the game's models and textures, with any resource packs.
2. Import the Overworld, and show it from above and at an angle.
3. Zoom out, as far as the whole world.
4. Add the Nether and the End.
5. Add day and night.
6. Refine how the maps look, with settings to keep them smooth on slower devices.
7. Show changes as they happen.
8. Show players.
9. Make the page feel more like Minecraft, with a fitting font, frames, and icons, on phones too.
10. Show named banners, in layers that can be switched on and off.
11. Package it up, ready to install.

After that comes an API for other mods (e.g. to show claims), then the 3D view. Blocks added by
mods, and connectors for other platforms, might come later.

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

## Licences

Everything in `connector/` is under the [MPL 2.0](connector/LICENSE), and everything in `service/`
is under the [AGPL 3.0](service/LICENSE).

NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
