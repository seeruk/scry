# Mods' layers are sent whole, and drawn on the ground

Other mods put areas on maps through the API (see ADR 0019), each in one of the mod's own layers.
An area has a name, maybe a description, and the blocks it covers in a dimension, as rectangles,
e.g. Resource Zones' chunks, or a claim's box. Markers can be added the same way later.

The connector sends every layer at once, when the server starts and whenever a mod changes one,
waiting so that it sends at most once a second while they're changing. Each time, they replace all
of the world's layers in the service, so a layer whose mod has been removed, or an area that's gone,
can't be left behind, and the service never has to merge changes. They're small, e.g. tens of KB
for a server's zones or claims, and only change when someone changes them, e.g. adds a zone.

The service keeps them in a file of the world's, so they're still shown while its server's offline,
or once it's archived. It tells pages over their stream when they've changed (see ADR 0016), and
pages fetch them all again.

A layer's name and colour come from its mod, but each world in the service's config can set them
again, by the layer's ID, and those win, as they do for maps' names (see ADR 0010). That way, they
can still be changed once a world's archived, and its mods are gone.

Pages draw an area on the ground, tinting the blocks in it with its layer's colour, with a line
along its edge, as the prototype in `lab/prototype-map` does. That way it follows the terrain in the
isometric view, as well as from above. Pointing at an area, or tapping it on a phone, shows its name
and description.

What's in a layer is up to its mod, but the connector leaves out areas in a dimension with no map,
as which dimensions there are could be the owner's secret (see ADR 0017). An owner can stop a layer
being sent in the connector's config, or hide a world's layers in the service's, as with banners.

## Consequences

- Changing one area sends every layer again, which would need to change for mods with many
  thousands of areas, e.g. to a message for each layer.
- Pages need to know which blocks are in which areas wherever they draw, including in reliefs.
- Areas' names and descriptions can be seen by anyone (see ADR 0008), so mods have to choose what
  they put in them.

## Considered Options

- **Sending only what's changed**: each message would be smaller, but the service would have to
  merge them, and a lost message, or a removed mod, would leave areas behind.
- **A message for each layer**: changing an area would send less, but the service couldn't tell
  when a mod's been removed, without a list of layers being sent as well.
- **Sending layers in the status** (see ADR 0017): it's sent every second, but layers rarely change.
- **Keeping layers in memory**, as the status is: there'd be no file, but an offline or archived
  world would have no areas.
- **Drawing areas as flat shapes over the map**: it's simpler, but at an angle, a shape at one
  height doesn't follow the ground.
- **Outlines as polygons**: they could be any shape, but mods have chunks and boxes, and rectangles
  make finding the areas under the pointer a simple test.
