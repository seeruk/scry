# A thin connector, and a separate service

The connector is the mod or plugin that runs on the Minecraft server. It does as little as it can:
it notices which chunks have changed, and sends their visible blocks (see ADR 0007) to a separate
service, along with what's live (e.g. players and the time). The service does the rest, such as
storing chunks, simplifying the map for when it's zoomed out, and serving it. That keeps the work
away from the game's ticks and memory, and the service can be on another machine, or be restarted
without touching the game.

The connector reads chunks through the game, and sends their blocks, biomes, and light in a format
of our own, not as region files. How the game saves chunks changes between versions, and the game
already knows how to read its own. The connector is made for each game version, but one service
supports them all. The service is in Go, and the web page is in TypeScript.

The connector is a Fabric mod at first, but nothing it sends depends on Fabric, so there can be
connectors for other platforms later (e.g. a plugin for Paper) that use the same service.

## Considered Options

- **Sending region files**: the connector would barely be simpler, and the service would have to
  read every version's chunk format, including old chunks the game hasn't upgraded yet. It'd also
  have to wait for the game to save before seeing a change.
- **Doing it all in a mod**, as most map mods do: there's only one thing to install, but the game
  and the map share the same machine, memory, and garbage collector.
- **Rust for the service**: it'd be fast, but Go is fast enough for what's mostly networking,
  storage, and simple loops. If the web page is ever too slow at building what it draws, that part
  could be in Rust, compiled to WebAssembly.
