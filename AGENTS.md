# Scry

Live web maps of a Minecraft server: a connector on the server sends visible blocks to a Go service,
and the browser draws them with WebGL. What's next is in `TODO.md`, in order.

## Layout

- `connector/` (MPL 2.0) is for everything that runs with Minecraft's code: `fabric/`, the connector
  for Fabric, `exporter/`, the asset exporter, `api/`, the API for other mods, and `test-worlds/`,
  which makes worlds to check the maps against.
- `service/` (AGPL 3.0) is for the Go service, with the web page it serves in `web/`.
- `lab/` is for prototypes, kept to learn from. Nothing in it is shipped, or used by the rest.
- `docs/asset-pack.md` describes the formats of the asset pack and biomes, which `AssetPack.java`,
  `BiomeLooks.java`, and the page's `src/looks/` have to match.
- `docs/chunk-format.md` describes how chunks are sent and stored, which `ChunkMessage.java`, the
  service's `internal/chunk`, and the page's `src/tile/message.ts` have to match. They all test the
  same example, so change them together.
- `docs/relief-format.md` describes how reliefs are made and stored, which the service's
  `internal/relief` and the page's `src/relief/` have to match. They test the same example too.
- `docs/status-format.md` describes the status, which the connector's `status` package, the
  service's `internal/status`, and the page's `src/map/status.ts` have to match.
- `docs/layer-format.md` describes the layers that other mods put on maps, which the connector, the
  service, and the page have to match.
- The connector and service share a format, not code. Before moving code between them, check
  ADR 0005, as their licences differ.

## Commands

Run `./gradlew build` in `connector/` to build and test everything in it, for every game version
in `settings.gradle.kts`. The tests use the game that Gradle downloads, and the connector's game
tests start a server with it. To run one version's tasks, name its project, e.g.
`./gradlew :fabric:26.4.1:build`. Then run `tools/check-jars.sh` to check that no jar has any of
Mojang's files in it.

Run `go test -race ./...` and `golangci-lint run ./...` in `service/`.

Run `npm test`, `npm run check`, and `npm run build` in `service/web/`. The service has the page
built into it, so build the page before the service.

Run `connector/test-worlds/make.sh` to make the test worlds and import them into a store of their
own. One has every block state, and the other has scenes for fluids, biomes, light, named banners,
and mods' areas, which a mod that only the test worlds' server has sets through the API. Look at
both, in both views, after changing how maps are drawn. Run it with `explore` to make a bigger world
as the game makes it, in a store of its own, with areas over its terrain, to look around and try the
controls in. Run it with `world` and a zip of a world someone's played to import that, in a store of
its own too. Put `--version` and a game version first to run that version's server.

## Before changing things

- Use the words in `GLOSSARY.md`, in code as well as docs, e.g. "server" is only ever the Minecraft
  server, and ours is the "service".
- Read the titles in `docs/adr/`, and any that bear on the work, before changing how something is
  designed. When a decision changes, its ADR changes with it.

## Rules

- **Mojang's files stay out of git, releases, and test data**, along with anything made from them,
  e.g. an asset pack, or a test's expected models (ADR 0002). Make test data by hand, or have the
  test download the game's files.
- **What's hidden stays on the server** (ADR 0007). Leave out hidden blocks, players, and banners in
  the connector, before anything is sent, not in the service or the page.
- **The server's main thread only copies what it has to** (ADR 0012). Everything else the connector
  does happens on another thread.
- **What's sent and stored can change freely until the first release** (ADR 0005). Change the
  connector, the service, and the page together, and import everything again, with nothing kept for
  older connectors. After the first release, the service has to keep reading what they send.
- **List changes owners would notice in `CHANGELOG.md`** (ADR 0020), in its Unreleased section,
  under `### Upgrading`, `### Connector`, or `### Service`. CI fails once the connector or the
  service changes after a release, until `tools/bump-version.sh` has moved the version on, and once
  the API changes after its release, until `tools/bump-version.sh --api` has moved its version on.
- **Commit with the `vcsVersion` active** (ADR 0015). Stonecutter keeps the connector's code as
  it is for one game version, and switching versions rewrites it, so run
  `./gradlew "Reset active project"` in `connector/` before committing.
- Commit messages have no attribution lines, e.g. no `Co-Authored-By`.
