# The layers' format

Layers are what other mods put on maps through the API. Each has areas, which have a name, maybe a
description, and the blocks they cover. The connector sends every layer at once, and the service
passes them on to pages. [ADR 0019](adr/0019-other-mods-use-an-api-of-its-own.md) and
[ADR 0021](adr/0021-mods-layers-are-sent-whole-and-drawn-as-boxes.md) say why.

## From the connector

The connector sends the layers when the server starts, once it's checked the service's formats, and
whenever a mod changes one, at most once a second:

```
PUT /connector/worlds/<world>/layers
Authorization: Bearer <key>
Content-Type: application/json
```

```json
{
  "format": 1,
  "layers": [
    {
      "id": "seers-resource-zones:zones",
      "name": "Resource zones",
      "colour": "#e8801a",
      "areas": [
        {
          "dimension": "minecraft:overworld",
          "name": "Resource zone",
          "description": "Reset at the start of each month",
          "rectangles": [[-160, -96, -1, 31], [0, -96, 47, -33]]
        }
      ]
    }
  ]
}
```

`format` is the version of the layers' format, which is 1 here. The service replies with 415 if it
doesn't read that version, saying the newest one it does.

The layers replace every layer that the service had for the world, so one that's left out is gone,
and an empty list removes them all. For each layer:

| Field | What it means |
| --- | --- |
| `id` | Identifies the layer, so it must be unique in the world. It's a namespace and a path, as the game's IDs are, e.g. the mod's ID, then what the layer has |
| `name` | The layer's name, up to 50 characters |
| `colour` | The layer's colour, as `#rrggbb`. It's left out for the page to pick one |
| `areas` | Its areas, which can be none |

For each area:

| Field | What it means |
| --- | --- |
| `dimension` | The ID of the dimension it's in |
| `name` | The area's name, up to 50 characters |
| `description` | More about it, up to 200 characters. It's left out if there's none |
| `rectangles` | The blocks it covers, as rectangles of `[west, north, east, south]`, i.e. the x and z of the north-western block, then of the south-eastern one, both in the area |

Names and descriptions are plain text, and each Unicode code point counts as one character. They
can't be blank, and the API refuses any that are too long. A chunk is a rectangle of 16 by 16
blocks, so the chunk at 0, 0 is `[0, 0, 15, 15]`. An area has at least one rectangle, and its
rectangles can touch or overlap, as the area covers every block in any of them.

The connector leaves out areas in a dimension that has no map in its config, and any layer whose ID
is in `hidden` in its config's `layers`.

The message can be up to 1 MB. The service replies with 400 if any of it is wrong, e.g. a name
that's too long, a rectangle whose west is east of its east, an area whose `dimension` isn't a
namespace and a path, or two layers with the same `id`. It takes two messages at once for each
world, then one a second, and replies to any more with 429, with how many seconds to wait in
`Retry-After`. If the connector can't send them, it tries again, waiting longer each time (up to a
minute), always with the newest layers.

## To pages

The service keeps each world's latest layers in a file in its folder, so they're still there after
it restarts. Pages get them all at once:

```
GET /worlds/<world>/layers
```

```json
{"layers": [{"id": "seers-resource-zones:zones", "name": "Resource zones", "colour": "#e8801a", "areas": [...]}]}
```

They're as the connector sent them, without `format`, and the list is empty if the world's
`show_layers` is false in the service's config. Pages are told whenever they're different, on the
stream of events that they keep open, from `GET /worlds/<world>/events` (see
[ADR 0016](adr/0016-pages-are-told-what-changed.md)):

```
event: layers
data: {}
```

A layer's `name` and `colour` are replaced by any that the world's `layers` in the service's config
sets for it, by its `id`:

```yaml
worlds:
  - id: survival
    layers:
      - id: seers-resource-zones:zones
        name: Mining zones
        colour: "#4fa3e0"
```

Either can be set alone, and one set for a layer that the connector hasn't sent is ignored.
