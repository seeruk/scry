# Surface maps and cave maps

Owners list their maps in the connector's config, and each is a dimension, a kind, and a height that
everything above is cut off at. The kind decides which of its blocks are visible:

- **Surface maps** show what daylight reaches. It goes straight down at full strength through
  anything that lets light through, so sea floors are kept however deep they are, then spreads up to
  15 blocks under overhangs and into cave mouths. It's stopped by whatever stops light in the game,
  including parts of blocks (e.g. the bottom of a slab, or farmland), so those keep a room secret
  too. Lava also stops it, as you can't see through it.
- **Cave maps** show everything that touches air or a fluid, so they have every cave and
  sealed room.

By default, the Overworld and the End have surface maps, and the Nether has a cave map cut at 90, to
take its roof off. A dimension can have more than one map, e.g. a cave map of the Overworld, but
that shows ores and hidden bases, so the config warns about it.

I compared the two on three regions of natural terrain. For a full region, a surface map came to
0.5 to 0.7 MB and showed about 2,000 blocks of ore, and a cave map came to 2.0 to 2.3 MB and showed
15,000 to 18,000.

## Consequences

- Daylight fades as it spreads, so the opening of a deep cave goes dark, and is drawn as black where
  the visible blocks stop.
- A room with a window or a doorway is on a surface map, as daylight gets in. A door or trapdoor
  doesn't stop it, even when it's shut, as it doesn't stop light in the game.

## Considered Options

- **Showing everything that touches air or a fluid on every map**: there's only one rule, but sealed
  bases have air in them, so they'd never be secret.
- **Minecraft's own light levels**: they're already worked out, but daylight fades in water, so deep
  sea floors would be missing, and the Nether has none at all.
