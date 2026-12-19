# How the connector sends chunks

The connector sends the service what can be seen of each explored chunk, several at a time. The
service stores its [tiles](#tiles) in the same format.

This is how version 1 is sent:

```
POST /connector/worlds/<world>/maps/<map>/chunks
Authorization: Bearer <key>
Content-Type: application/octet-stream
Content-Encoding: gzip
```

The `<world>` is the world's ID, and the `<map>` is the map's, both from the connector's config,
and both only have a to z, 0 to 9, - and _ in them. The `<key>` is the world's secret, in both the
connector's and the service's config. Each chunk replaces everything the service had for it.

The connector sends the same message again, waiting longer each time (up to a minute), until it gets
a status from 200 to 299. It doesn't read the rest of the reply, unless it's 415. A service should
reply with 401 if the world isn't in its config, is archived, or has another key, and 415 if it
doesn't read the message's version, saying the newest one it does, or if it isn't zipped with gzip.
It replies with 413 if the message is too big, and 400 if it can't be read.

A message can have up to 1,024 chunks, and be up to 4 MB, or 16 MB once it's unzipped. That's far
more than a tile needs.

## The message

Once it's unzipped, a message has these, one after another:

| What | Written as |
| --- | --- |
| The format's version | A number |
| The lowest Y in the world, e.g. -64 | A signed number |
| Every block state in the message | Names |
| Every biome in the message | Names |
| How many chunks there are | A number |
| Each chunk | See [Chunks](#chunks) |

They're written as:

- **A number** has 7 bits in each byte, with the lowest first. A byte's highest bit is set if there
  are more to come. It's the same as a varint in Protocol Buffers.
- **A signed number** is written as a number, after turning 0, -1, 1, and -2 into 0, 1, 2, and 3,
  and so on. It's the same as a `sint32` in Protocol Buffers.
- **Text** is the number of bytes in it, then the text in UTF-8.
- **Names** start with a number for how many there are, then each is text.

A state's name is its block's ID, then its properties, as in an [asset pack](asset-pack.md#blocks),
e.g. `minecraft:oak_slab[type=bottom,waterlogged=false]`. A block with no properties only has its
ID, e.g. `minecraft:stone`.

Any property that gives away something hidden has its default, e.g. a note block's `instrument`,
which depends on the block under it.

## Chunks

Everything in a chunk goes from the bottom layer up, then from north to south, then from west to
east. It has the same number of blocks, states, and visible sides, so each block has the one in the
same place in each list:

| What | Written as |
| --- | --- |
| The chunk's X, then its Z | Signed numbers |
| The biome of each of its 256 columns | Numbers, which are indexes in the message's biomes |
| How many visible blocks it has | A number |
| Where each block is | Numbers, which are how far each is from the last |
| Each block's state | Numbers, which are indexes in the message's states |
| Each block's visible sides | A byte each |
| Which of those sides show water, for each block that has some | A byte each |
| The light in each space that those sides face | A byte each |
| The corners of each fluid that can be seen | See [Fluids' corners](#fluids-corners) |
| How many sections have passages, then each one's | A number, then 6 bytes each |
| Its named banners | See [Banners](#banners) |

Indexes start from 0. A chunk with no visible blocks is still sent, as it's been explored.

A column's biome is the one at its highest visible block, or at the lowest Y if it has none.

### Where blocks are

A block's position is `((y - lowest Y) * 16 + z) * 16 + x`, where `x` and `z` are from 0 to 15. The
first block's is how far it is from 0.

### Sides

Each side that can be seen is a bit, from the lowest: down, up, north, south, west, and east. Then
there's one more if the block can be seen into or around from one of those sides (e.g. a torch,
glass, or water), for the parts of it that aren't against a side. A slab at the top of its space
doesn't have it if only its top can be seen, for example.

A side isn't there if daylight doesn't reach the space it faces, it can't be seen from the sky,
and it isn't in an unexplored chunk (see [ADR 0011](adr/0011-surface-maps-and-cave-maps.md)). It
isn't there either if the block in that space covers it, as a slab or carpet does to the top of the
block below. It's also left out between two blocks with the same state if the game doesn't draw it
there (e.g. between two blocks of glass), and between water or lava and any block with the same
fluid in it.

There are three exceptions on surface maps:

- A side is there if it faces a space with only a fluid in it, and the space above that is open,
  as it's seen over the fluid's surface. That's for lava, which daylight doesn't reach.
- A block with another visible side also has any sides that face blocks that can be seen into or
  around, even where daylight doesn't reach, e.g. the floor under grass where daylight stops.
- A side that faces an unexplored chunk isn't there if its block isn't solid, daylight doesn't
  reach it, and it can't be seen from the sky, e.g. grass or water in a cave, so darkness takes
  its place.

### Darkness

On a surface map, a hidden block or space that faces one that can be seen into is sent as a block
of darkness, with the state `minecraft:void_air`. That's a space that daylight reaches, that can be
seen from the sky, or that has a visible block in it that doesn't fill it, e.g. tinted glass.
Darkness's visible sides are the ones that face those spaces, unless their blocks cover them. It's
drawn black, so what's behind it can't be seen through, whatever's really there.

### Water in blocks

A block can have water in it as well as its own look, e.g. a waterlogged fence, or seagrass. If its
water can be seen, the highest bit of its sides is set, and it has a byte in the next list. That has
a bit for each of its visible sides that show water, in the same order, so it's never 0, and never
has the seventh bit.

Water isn't shown against other water, or on a side that the block covers itself, e.g. the bottom of
a bottom slab. That means a fence deep underwater shows none, and is drawn as if it were dry.

`minecraft:water` itself never has a byte in this list, as all of its visible sides show water.

### Light

Every visible side faces a space: the one next to it, or the block's own for the seventh bit. Each
space is in the list once, even if several sides face it. How many there are isn't written, so work
out which they are from the blocks' sides. They can be just outside of the chunk, with an `x` or `z`
of -1 or 16, or a `y` that's one above the top of the world.

The higher 4 bits are daylight, and the lower 4 are light from other blocks, both from 0 to 15.
A space that only darkness faces has 0, as light there could give away what's hidden.
Light from other blocks works as it does in the game. Daylight differs by going straight down at
full strength through anything that lets light through (e.g. water and leaves), and by stopping at
lava (see [ADR 0011](adr/0011-surface-maps-and-cave-maps.md)).

### Fluids' corners

A fluid's top slopes, so the corners of each block's top can be at different heights. They're
worked out as the game does, from the fluid around it, so the tops of two blocks of fluid next to
each other meet.

They're written for every block that has a fluid that can be seen: water and lava, and every block
with a water byte. First there's a number for how many blocks have them, then for each block, a
number for how far its index is from the last one's (or from 0 for the first), then 4 bytes. Those
are the heights of the corners at the north-west, north-east, south-west, and south-east, in 255ths
of a block.

### Passages

Passages say which sides of each of a chunk's sections open spaces join, as the game works out for
cave culling. Sections are 16 blocks high, from the lowest Y up. Each has a byte for each side, in
the same order as [sides](#sides), with a bit for each side, in the same order, that open spaces
join to it. Its own bit is set if any open space touches it.

A visible block's space is open if a visible side faces it. Any other space is open if it's above
its column's highest visible block, or if open spaces that visible sides face join it without going
through visible blocks. That leaves out hidden blocks, as no visible side faces them. Only the
chunk's own blocks count, so open spaces don't join through its sides to the next chunk's.

The connector never sends them, so it always writes 0 sections. The service works them out for each
chunk of a cave map as it arrives, replacing any that were sent, and leaves them out on surface
maps, which don't use them. They're only written up to the section of the chunk's highest visible
block, as every section above that is open, from every side to every other.

### Banners

If `banners.show` is true in the connector's config, banners that players have named, e.g. in an
anvil, are sent with the chunk they're in, but only if their block is visible, so a banner in a
hidden room stays hidden. That's banners standing on the ground and on walls. Their names are plain
text, without any colours or styles, and with the spaces at each end trimmed. A name over 50
characters is cut to its first 49, with any spaces at the end trimmed, then "…". A banner whose name
is empty once it's trimmed isn't sent.

First there's a number for how many there are. Then for each banner, there's a number for how far
its block's index is from the last banner's (or from 0 for the first), then its colour as text, and
its name as text. Its colour is the name of the dye that its base is, e.g. `red` or `light_blue`.

The service keeps banners apart from tiles (see [Banner markers](#banner-markers)), so a tile never
has any.

## The list of maps

Before any chunks, the connector sends the list of maps in its config, each time the server starts,
and each time an import's started again, e.g. with `/scry import`:

```
PUT /connector/worlds/<world>/maps
Authorization: Bearer <key>
Content-Type: application/json

{"format": 1,
 "maps": [{"id": "nether", "name": "Nether", "dimension": "minecraft:the_nether", "kind": "cave", "scale": 8}],
 "dimensions": [{"id": "minecraft:the_nether", "name": "Hell"}]}
```

The `format` is the version of the list's format, which is 1 here. The service replies with 415 if
it doesn't read that version, saying the newest one it does.

Each map's `name` is what visitors see. The `kind` is `surface` or `cave`, as in the connector's
config (see [ADR 0011](adr/0011-surface-maps-and-cave-maps.md)). The `scale` is how far apart things
are in the dimension, compared to others, as in the game, so a place's X and Z times its `scale` are
where it is in a dimension with a scale of 1. Maps of dimensions the server doesn't have are left
out. The `dimensions` are the names that the connector's config gives the maps' dimensions, and
only those, so a dimension may have no name here.

Each map also has its `lighting`, which is how the game lights its dimension:

```json
{"block_light_colour": "#ffd88c", "day": {"clock": "minecraft:overworld", "ticks": 24000,
  "strengths": [1, 1, 0.98], "colours": ["#ffffff", "#ffffff", "#fcfcff"]}}
```

The `block_light_colour` is the colour of light from blocks, e.g. torches. The `day` is how daylight
changes over a day of the clock with the ID `clock`, which is `ticks` long. It has daylight's
strength, from 0 to 1, and its colour, at 240 even steps from the start of the day (only 3 are
shown here). They're sampled from the dimension's timelines, so they change as the game's do, along
with any data packs. Dimensions with no day or night, e.g. the Nether, have no `day`, and are in
full daylight.

Visitors' browsers get every world's list from `GET /worlds`, with the worlds in the service's
config, in its order:

```json
{"worlds": [{"id": "cubic-oasis-2", "name": "Cubic Oasis: Season 2", "archived": false, "accent": "#a4cc87",
  "maps": [], "dimensions": []}]}
```

Each world's `maps` are as its connector sent them, so there are none until it has, except that the
service's config can give each a different `name`. Each map also has an `accent`, which is the
colour of selected controls while it's shown: the map's own in the service's config, or else its
world's. Either `accent` is left out if the config doesn't set it. The `dimensions` have the name of
each dimension that there's a map of, in the order of its first map. That's the name in the
service's config, or else the connector's, or else the game's own name for one of its dimensions,
or else one made from the last part of its ID, e.g. "The Aether" for `aether:the_aether`. Browsers
can only get the tiles of maps in the list.

## Tiles

The service stores and serves each tile as [a message](#the-message) with all of its explored
chunks, from north to south, then from west to east:

```
GET /worlds/<world>/maps/<map>/tiles/<x>/<z>
```

The `<x>` and `<z>` are the tile's position, which is its chunks' positions divided by 8, rounded
down. The service replies with 204 if none of the tile has been explored, and 404 if the address
can't be a tile's. Browsers keep each tile, but ask if it's changed before they use it again, and
get a 304 if it hasn't.

## Banner markers

Visitors' browsers get every banner that can be seen on a world's maps from `GET
/worlds/<world>/banners`:

```json
{"banners": [{"map": "overworld", "x": -13, "y": 70, "z": 37, "colour": "red", "name": "Home"}]}
```

They're on the maps in the world's list, in the list's order, then from north to south and from west
to east, by their chunks. A banner on more than one map is listed for each. There are none if the
service's config doesn't show the world's banners.

Pages are told when any banner changes by a `banners` event, with `{}` as its data, in the world's
stream of events from `GET /worlds/<world>/events`.

## Which versions the service reads

Before it sends anything, the connector asks the service for the newest version of each format that
it reads, with no key:

```
GET /connector/formats
```

```json
{"maps": 1, "chunks": 1, "asset_pack": 1, "biomes": 1, "status": 1, "layers": 1}
```

If the service replies with 404, or reads an older version of any format than the connector sends,
the connector logs which, and sends nothing until the server's restarted. If anything else goes
wrong, it asks again, waiting longer each time.

## Changing it

Until the first release, the format changes freely, and everything's imported again (see
[ADR 0005](adr/0005-one-repo-with-two-licences.md)), so nothing has to read older versions. After
the first release, older connectors have to keep working, so any change needs a new version. The
service converts what they send to the newest version as it arrives, and upgrades the tiles it's
stored when it starts, so pages only ever read the newest.
