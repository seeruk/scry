# Scry

Live web maps of your Minecraft server, drawn in the browser to look like the game. Scry is free,
open source, and made to be light on your server, with very little to store.

## How it works

- The **connector** is a mod that runs on your Minecraft server, and sends what can be seen on
  your maps.
- The **service** stores it, and serves the maps. It can be on the same machine, or another.
- The **browser** draws the maps, from above or at an angle.

Blocks that can't be seen never leave your server, so ores, caves, and sealed bases stay secret,
unless you choose to show caves on a map of their own.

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
- [docs/layer-format.md](docs/layer-format.md) describes what other mods put on maps, as it's sent
  to the service and on to pages.
- [docs/releasing.md](docs/releasing.md) describes how Scry and its API are versioned and released.
- [docs/adr/](docs/adr) has the decisions behind Scry, and why we made them.
- [TODO.md](TODO.md) has what's next.

## Checking a release

Each [release](https://github.com/seeruk/scry/releases) has `SHA256SUMS`, with a checksum for each
of its files. To check the files you've downloaded, run this in the folder they're in (or
`shasum -a 256 -c SHA256SUMS --ignore-missing` on macOS):

```bash
sha256sum -c SHA256SUMS --ignore-missing
```

Each file, and the container image, also has an attestation that it was built by this repo's
release workflow, from the commit that the release's tag points at. To check one with the
[GitHub CLI](https://cli.github.com):

```bash
gh attestation verify scry-fabric-0.1.0+26.4.jar --repo seeruk/scry \
  --signer-workflow seeruk/scry/.github/workflows/release.yml
gh attestation verify oci://ghcr.io/seeruk/scry:0.1.0 --repo seeruk/scry \
  --signer-workflow seeruk/scry/.github/workflows/release.yml
```

## Licences

Everything in `connector/` is under the [MPL 2.0](connector/LICENSE), and everything in `service/`
is under the [AGPL 3.0](service/LICENSE).

NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
