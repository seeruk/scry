# Surface maps and cave maps

Owners list their maps in the connector's config, and each is a dimension, a kind, and maybe a
height that everything above is cut off at. The kind decides which of its blocks are visible:

- **Surface maps** show what daylight reaches, and what can be seen from the sky. Daylight goes
  straight down at full strength through anything that lets light through, so sea floors are kept
  however deep they are, then spreads up to 15 blocks under overhangs and into cave mouths. A space
  can be seen from the sky if a line could reach it from there, straight down, or down at the map's
  30° and turned to any side. Both are stopped by whatever stops light in the game, including parts
  of blocks (e.g. the bottom of a slab, or farmland), so those keep a room secret too. Lava also
  stops them, as you can't see through it, though what's beside it can still be seen over its
  surface. Sides that face unexplored chunks can be seen too, so the edge of the explored world is
  cut open. Where that cuts through somewhere daylight doesn't reach, and that can't be seen from
  the sky, e.g. a cave, only solid blocks show. Anything else there, e.g. grass or water, is hidden
  like the air around it.
- **Cave maps** show everything that touches air or a fluid, so they have every cave and
  sealed room.

What can be seen from the sky is found by following paths down from it, through the tile and the
chunks around it, once for each quarter turn. A path can always go down, and can go across as far
as a line at 30° could, along each axis, plus a space, as a line can start anywhere in one. So
paths reach everything that lines could, and a little more, but never less. Paths from past the
chunks around the tile aren't followed, so a sealed cavern that carries on past them stays secret.

Where a hidden space faces one that can be seen into, it's sent as darkness, which is drawn black.
Everything that a map's views could see is on it, so they never see darkness. It's there so that
a view from any other angle, e.g. in 3D, sees black where what's on the map ends, not through to
the sky. A block that's visible from another side shows its own sides that face what can be seen
into, e.g. the floor under grass where daylight stops, as they're seen through it.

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

- Daylight fades as it spreads, so what's seen down a deep cave, or under the middle of a wide
  floating build, is drawn as dark as it is in the game.
- Anything that can be seen into but stops light, e.g. tinted glass, has darkness behind it, so the
  map can't be seen through it.
- A view from another angle, e.g. in 3D, sees a cave go black a little way in, where what could be
  seen from the map's views ends.
- Paths can go straight down a shaft, then across, so the first few blocks of a tunnel at the foot
  of one are on the map, though no line at 30° gets that far.
- The edge of the explored world shows what's inside it, ores and all, though a cave there is only
  its walls and darkness.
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

- **Showing everything that touches air or a fluid on every map**: there's only one rule, and
  nothing can be seen through from any angle, but sealed bases have air in them, so they'd never be
  secret. Tiles were also 3 to 4 times bigger. In a busy world, each took about 9 MB on the
  graphics chip, which is too much for phones and older computers.
- **Lines of sight from 8 sides**: they missed what can be seen with the view turned between them,
  so it saw through caves there, and only following the middle of each space missed more.
- **Only what daylight reaches, with darkness where it runs out**: it needs no lines of sight, but
  the darkness was in the air, so under a wide floating build it was a pillar from the ground up to
  it, around the air that daylight didn't reach. Putting it on the hidden blocks that can be seen
  from the sky instead drew them black, though there was nothing to see through.
- **Only what can be seen from the sky**: rooms with windows only showed what's in a line with
  them, and darkness in the air where the lines stopped was at the map's angle, so it showed as
  black staircases, e.g. under every floating build. Lines that start in the middle of a space can
  miss what's seen of its edges, and nothing was widened to make up for it.
- **Minecraft's own light levels**: they're already worked out, but daylight fades in water, so deep
  sea floors would be missing, and the Nether has none at all.
