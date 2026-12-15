# Surface maps and cave maps

Owners list their maps in the connector's config, and each is a dimension, a kind, and maybe a
height that everything above is cut off at. The kind decides which of its blocks are visible:

- **Surface maps** show what daylight reaches. It goes straight down at full strength through
  anything that lets light through, so sea floors are kept however deep they are, then spreads up to
  15 blocks under overhangs and into cave mouths. It's stopped by whatever stops light in the game,
  including parts of blocks (e.g. the bottom of a slab, or farmland), so those keep a room secret
  too. Lava also stops it, as you can't see through it.
- **Cave maps** show everything that touches air or a fluid, so they have every cave and
  sealed room.

A cave map also takes the roof off its highest caves under the cut, or under the top of its
dimension, e.g. the Nether's roof. Each column of blocks is cut at the top of its highest gap of 4
or more blocks of air, so small pockets in the roof are left in. A column with no gap, e.g. in a
wall between two caverns, is cut as high as the nearest columns with one, up to 15 blocks away.
That's less than a chunk, so the columns just outside a tile are cut the same in each tile that
reads them.

By default, the Overworld and the End have surface maps, and the Nether has a cave map with its roof
taken off. A dimension can have more than one map, e.g. a cave map of the Overworld, cut at 0 to
show its deepest caves, but that shows ores and hidden bases, so the config warns about it.

I compared the two on three regions of natural terrain. For a full region, a surface map came to
0.5 to 0.7 MB and showed about 2,000 blocks of ore, and a cave map came to 2.0 to 2.3 MB and showed
15,000 to 18,000.

## Consequences

- Daylight fades as it spreads, so the opening of a deep cave goes dark. Where the visible blocks
  stop, the connector sends darkness, which is drawn as black, so the cave can't be seen through.
  That goes behind anything that can be seen through without daylight too, e.g. tinted glass.
- A room with a window or a doorway is on a surface map, as daylight gets in. A door or trapdoor
  doesn't stop it, even when it's shut, as it doesn't stop light in the game.
- A gap of 4 or more blocks of air in the Nether's roof shows as a pillar going up to it.
- Anything above the roof, e.g. a path on top of the Nether's, isn't on its cave map. An owner who
  wants it can add another map.

## Considered Options

- **Only cutting at one height**: it's simple, but no height works everywhere. At 90, most of the
  Nether's map was the flat tops of netherrack where it was cut. At 60, more of its caverns showed,
  but anything taller, like a Nether fortress, was always cut through.
- **A height that visitors can move**: it's the most flexible, but tiles would have every block that
  touches air, so they'd be much bigger, and reliefs would be needed for many heights.

- **Showing everything that touches air or a fluid on every map**: there's only one rule, but sealed
  bases have air in them, so they'd never be secret.
- **Minecraft's own light levels**: they're already worked out, but daylight fades in water, so deep
  sea floors would be missing, and the Nether has none at all.
