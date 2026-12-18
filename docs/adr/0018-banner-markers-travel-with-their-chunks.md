# Banner markers travel with their chunks

Banners that players have named in an anvil are marked on the map, as they're how players already
label places in the game. The connector sends them in their chunk's message, after its blocks, so
a chunk that's sent again, whether it's changed or imported, always brings its banners with it,
and a banner that's broken or renamed is never left behind. They take the same path as everything
else in a chunk (see ADR 0012).

Only a banner whose block is visible on a map is sent for that map, so a banner in a sealed base
stays secret, as its blocks do (see ADR 0007), and a banner in a cave only shows on cave maps.
Unnamed banners aren't sent at all. Names are sent as plain text, cut to 50 characters, and each
banner's colour is sent as the name of its dye, e.g. `light_blue`, as the server has no colours for
dyes. The page has its own colour for each.

The service keeps each map's banners in a file of their own, out of its tiles, so it can list a
whole world's banners without reading every tile. Like everything else it keeps, the file is
rebuilt by importing the world again (see ADR 0013). Pages ask for the list when they open a world,
and again whenever the stream they have open says it's changed (see ADR 0016).

## Consequences

- A banner that's visible on several maps of its dimension is listed once for each, and pages put
  them together as one.
- An owner can stop banners being shown in the connector's config, so they're never sent, or for
  one world in the service's config, which keeps them but doesn't show them.
- A page loads a world's whole list at once, which is fine for the hundreds of banners a server
  might have, but would need to change for many thousands.

## Considered Options

- **Sending banners in the status, like players** (see ADR 0017): it's sent every second, but
  banners rarely change, and only a chunk's message knows which blocks are visible.
- **Sending banners in messages of their own**: they'd be apart from blocks, but they could then
  disagree with them, e.g. a banner broken while its message was waiting.
- **Keeping banners in tiles**: there'd be nothing else to store, but a page would only know about
  banners in the tiles it's loaded, so it couldn't list them all.
- **Sending every named banner, and leaving it to the page which to show**: it's simpler, but anyone
  could read where the hidden ones are.
