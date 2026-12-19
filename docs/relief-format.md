# How reliefs are made and stored

Zoomed out, a map's drawn from its [reliefs](../GLOSSARY.md#maps), not its blocks. The service makes
them from the map's [tiles](chunk-format.md#tiles), and stores and serves each one as a file.

Each relief is 128 by 128 pixels. At level 0, there's one for each tile, with a pixel for each
block. Each level above has a pixel for twice as many blocks each way, so a relief there is made
from 4 at the level below. They go up to level 12, where a relief is 524,288 blocks wide.

```
GET /worlds/<world>/maps/<map>/reliefs/<level>/<x>/<z>
```

The `<x>` and `<z>` are the relief's position at its level, which at level 0 is its tile's. The
service replies with 204 if none of it has been explored, and 404 if the address can't be a
relief's. Browsers keep each relief, but ask if it's changed before they use it again, and get a 304
if it hasn't.

## What's in a pixel

A pixel at level 0 has the colour of what can be seen from straight above, in its column's biome.
It's worked out from the blocks' faces that face up, from the top block down:

- Each face's colour is its texture's average, tinted as the [asset pack](asset-pack.md) says.
- A block covers as much of what's under it as its faces do, less any of their textures that can be
  seen through. Plants that only have upright faces don't cover anything, for example.
- Under water, a block fades towards deep blue, as it does on the page, and the water's own colour
  goes over it. Water stops at its bottom, if that can be seen, or at the first block with no water
  in it, which is the last that's under it.

Its height is the top of the first block that covers at least half of it, in whole blocks. A
fluid's top counts as 8 ninths of a block high however far it's flowed, so lakes are level, as they
nearly are in the game. Its light is the light from other blocks on top of its highest block,
or in it if its top can't be seen (e.g. a torch). Daylight isn't in it, as the page lights reliefs
for the time of day.

A pixel above level 0 has the average colour, height, and light of the 4 under it that have anything
there.

## The format

Each relief is stored and sent compressed with gzip. Once it's unzipped, it has a byte for its
format's version, which is 1, then 7 planes of 16,384 bytes. Each plane has a byte for every pixel,
from north to south, then from west to east:

1. Red.
2. Green.
3. Blue.
4. 255 if there's anything there, or 0 if there isn't.
5. The light from other blocks, from 0 to 15.
6. The lower byte of the height, as a signed 16-bit number.
7. Its higher byte.

Every number but the first in each row is written as how much it's gone up from the one to its west,
which makes reliefs compress better. For the colours and light, that's each byte, wrapping around at
256. For the heights, it's the 16-bit height, before it's split into bytes.

For example, a relief with only its 2 most north-western pixels, at `#102030`, 64 blocks high, and
in light of 15, then `#302010`, 62 blocks high, and in light of 3, starts each plane with these, and
the rest is 0:

| Plane | First 3 bytes |
| --- | --- |
| Red | `10 20 D0` |
| Green | `20 00 E0` |
| Blue | `30 E0 F0` |
| Anything there | `FF 00 01` |
| Light | `0F F4 FD` |
| Height's lower byte | `40 FE C2` |
| Height's higher byte | `00 FF FF` |

## When they're made

The service makes a tile's relief again shortly after its chunks are stored, along with each level
above it, up to the first that comes out the same as before. Tiles that change close together are
made together, so the levels above are only made once for all of them.

Their colours come from the asset pack and biomes, so they're all made again when either changes.
`reliefs.json` in each world's folder has what its reliefs were last made from. Deleting it has
that world's all made again when the service starts.

## Changing it

Reliefs are only ever made by the service, so a change only has to keep the page reading what the
service writes. The format's version is in `reliefs.json` too, with `drawing`, the version of how
they're made from tiles, so a new version of either has every relief made again. When only how
they're made changes, e.g. their colours, raise `drawing` instead of the format's version.
