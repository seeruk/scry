# The asset pack's format

An asset pack is everything a map is drawn with, made by the asset exporter from one version of the
game. It's a zip file, and this is version 1 of its format:

| File | What's in it |
| --- | --- |
| `pack.json` | The format's version, and what the pack was made from |
| `blocks.json` | How every block looks |
| `textures/<number>.png` | The textures that blocks use |
| `colormaps/<name>.png` | The colours of `grass`, `foliage`, and `dry_foliage` in each climate |
| `skins/<number>.png` | The default skins that the game gives players, from 0, in the order it picks them from |

Read `pack.json` first, and stop if its `format` isn't one you know:

```json
{"format": 1, "minecraft": "26.4", "resourcePacks": ["faithful.zip"]}
```

The `resourcePacks` are in the order they were given, with the top one first.

The version goes up whenever something that reads packs would have to change. New fields don't
count, so ignore any you don't know. A field is left out if it has no value.

## How it gets to the service

The connector makes one when the server starts, unless it already has one made from the same version
of the game and the same resource packs. The owner has to accept the Minecraft EULA in the
connector's config first. It's made in the `scry` folder, in the server's own folder.

The connector then asks for the SHA-256 of the one that the service has, which is the reply's
`ETag`, or a 404 if there isn't one. It only sends its own if they're different, and keeps trying
until it gets a status from 200 to 299:

```
HEAD /connector/worlds/<world>/asset-pack
PUT /connector/worlds/<world>/asset-pack
Authorization: Bearer <key>
```

The service replies with 415 if it doesn't read the pack's `format`, saying the newest version it
does, and 400 if it isn't a pack. It can be up to 128 MB. Visitors' browsers get it as it was sent,
from `GET /worlds/<world>/asset-pack`.

If the server can't make one (e.g. it's short on memory, or can't reach Mojang), make it on another
machine, and put it in the world's folder in the service's storage folder, e.g. as
`worlds/cubic-oasis-2/asset-pack.zip`. Leave the connector's `accept_minecraft_eula` as false, or
it'll replace yours with its own.

## Making one yourself

The asset exporter is in the connector's jar, as `scry/asset-exporter.jar`. Take it out of the jar
that the server has, as it's built for the same game version, then run it:

```bash
unzip -p scry-fabric-0.1.0+26.4.jar scry/asset-exporter.jar > asset-exporter.jar
java -jar asset-exporter.jar --game-files game-files --accept-eula assets.zip
```

It needs Java 25, and downloads about 110 MB from Mojang the first time.
`--accept-eula` means that you accept the [Minecraft EULA](https://aka.ms/MinecraftEULA). Add
`--resource-pack <pack>` to use a resource pack, or several, with the top one first.

To build it from this repo instead, run `./gradlew :exporter:26.4:jar` in `connector/`, with the
connector's game version in place of 26.4. It's then in `exporter/versions/26.4/build/libs`.

The same game and resource packs always make the same file. Nobody else can be given it, as it's
made from Mojang's files (see [ADR 0002](adr/0002-nothing-of-mojangs-is-published.md)).

## Blocks

`blocks.json` has these lists, which refer to each other by index, from 0, so that nothing has to be
in it twice:

| Field | What's in it |
| --- | --- |
| `blocks` | For each block, the index in `looks` for each of its states |
| `looks` | The different ways that states can look |
| `models` | The indexes in `faces` that make up each model, in the order to draw them |
| `faces` | Every face of every model |
| `fluids` | How water and lava look |
| `textures` | Every texture |

A state is named after its properties, in alphabetical order, with no spaces. A block with no
properties has one state, with an empty name:

```json
{
  "minecraft:stone": {"": 1},
  "minecraft:oak_slab": {"type=bottom,waterlogged=false": 812, "type=top,waterlogged=false": 811}
}
```

The water in a waterlogged block isn't part of its look, so it has to be drawn as well, on the sides
that [its chunk gives](chunk-format.md#water-in-blocks). Some blocks always have water in them, but
they have no `waterlogged` property that says so: `kelp`, `kelp_plant`, `seagrass`, `tall_seagrass`,
and `bubble_column`.

### Looks

| Field | What it means |
| --- | --- |
| `variants` | The models that a block's is picked from, each with its index (`model`), and a `weight` |
| `tints` | The colours that its faces can be tinted with |
| `hides` | The sides that it completely covers, so nothing behind them can be seen |
| `joins` | The sides that aren't drawn when the same block is next to them, e.g. on glass |

Variants are for blocks that are varied at random, e.g. grass, which is turned in different ways.
One with a weight of 3 comes up three times as often as one with a weight of 1. Pick one from the
block's position, so it's the same every time. Blocks that aren't drawn (e.g. air) have one variant,
and its model has no faces.

A tint is either a colour (e.g. `#4c0000`), or `grass`, `foliage`, `dry_foliage`, or `water`, which
depend on the biome.

Sides are `down`, `up`, `north`, `south`, `west`, and `east`.

### Faces

| Field | What it means |
| --- | --- |
| `texture` | The index of its texture |
| `corners` | Where its four corners are, as `[x, y, z]` |
| `uvs` | Where each corner is on the texture, as `[u, v]`, from the top left at 0 to 1 |
| `layer` | `solid`, `cutout` if it has holes, or `translucent` if it can be partly seen through |
| `cull` | The side it's on, if it can't be seen when the block next to that side hides it |
| `shade` | The side it's shaded as. If it's left out, work it out from the face's angle |
| `tint` | The index in the look's `tints` to multiply its colours by. If it's left out, don't |
| `light` | The least light to draw it with, from 0 to 15, for blocks that glow |
| `ambientOcclusion` | Whether the blocks around it darken its corners |

Corners are in blocks, from the block's corner that's lowest, and furthest north and west. They go
anticlockwise when you're looking at the front of the face. Some are outside of the block, e.g. on a
dragon's head.

Some of a model's faces are in exactly the same place, e.g. a banner's dyed flag, which goes over
its plain one. The later one in the model goes on top.

A face with a `cull` is hidden when the block next to that side has the opposite side in its
`hides`, or when it's the same block, and the side is in `joins`.

### Textures

```json
{
  "name": "minecraft:block/prismarine",
  "image": "textures/412.png",
  "width": 16,
  "height": 16,
  "animation": {
    "frames": [{"index": 0, "ticks": 300}, {"index": 1, "ticks": 300}],
    "interpolate": true
  }
}
```

The `width` and `height` are for one frame. An animated texture's image has all of its frames, in
rows, and a frame's `index` counts along each row in turn. If `interpolate` is true, each frame
fades into the next. To keep it still, use the first frame that's listed.

### Fluids

```json
{
  "minecraft:lava": {"still": 515, "flowing": 1324, "layer": "solid"},
  "minecraft:water": {
    "still": 514, "flowing": 1325, "overlay": 1326, "layer": "translucent", "tint": "water"
  }
}
```

A fluid's shape depends on what's around it, so only how it's drawn is here:

| Field | What it means |
| --- | --- |
| `still` | The index of the texture for its top |
| `flowing` | The index of the texture for its sides, and for its top where it flows |
| `overlay` | The index of the texture for its sides against some blocks, if that's different |
| `layer` | The same as for a face |
| `tint` | The tint itself, like the ones in a look's `tints`, and not an index |

The blocks that `overlay` is for are leaves, glass (but not glass panes), ice (but not packed ice),
slime, honey, and copper grates.

## Colormaps

A colormap is an image of 256 by 256 pixels, with the colour for each climate. For a biome's
temperature and downfall, both limited to between 0 and 1, the pixel is:

```
x = floor((1 - temperature) * 255)
y = floor((1 - downfall * temperature) * 255)
```

Some biomes have colours of their own instead, which come from the [server](#biomes), as does the
colour of their water.

## Skins

The default skins are as the game has them, with any resource packs, and are 64 by 64 pixels. A
player with no skin of their own gets the one at their UUID's `hashCode()` in Java, modulo how many
there are, as [their status](status-format.md#faces) says.

## Biomes

Data packs can add biomes, and change the game's own, so the connector sends how they look each time
the server starts, with `PUT /connector/worlds/<world>/biomes`. Visitors' browsers get them from
`GET /worlds/<world>/biomes`. This is version 1 of their format:

```json
{
  "format": 1,
  "biomes": {
    "minecraft:plains": {"temperature": 0.8, "downfall": 0.4, "water": "#3f76e4"},
    "minecraft:swamp": {
      "temperature": 0.8, "downfall": 0.9, "water": "#617b64",
      "foliage": "#6a7039", "dryFoliage": "#7b5334", "grassModifier": "swamp"
    }
  }
}
```

The service replies with 415 if it doesn't read their `format`, saying the newest version it does.

| Field | What it means |
| --- | --- |
| `temperature`, `downfall` | Its climate, to find its colours in the [colormaps](#colormaps) |
| `water` | The colour of its water |
| `grass`, `foliage`, `dryFoliage` | Its own colours, to use instead of the colormaps' |
| `grassModifier` | How its grass's colour is changed, after working it out |

A `grassModifier` is one of these:

- **`dark_forest`** mixes the colour evenly with `#28340a`.
- **`swamp`** replaces it with `#6a7039`, or `#4c763c` in patches.

## What isn't in it

- Anything that comes from a block's own data, e.g. a sign's text, or a banner's pattern.
- How far the game moves some plants from the middle of their block, so they look less regular.
- Blocks added by mods.
