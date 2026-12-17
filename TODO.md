# To do

What's next, in order. Scry isn't released yet, so any of these can change what's sent or stored,
and everything can be imported again.

## Loading tiles

Timed on the HermitCraft store, on an M3 Max, for the 36 tiles around spawn: a worker takes about
50 ms to mesh a tile, and 4 ms to read it, and uploading it takes 0.3 ms of the page's time. Only
on cave maps, finding a tile's passages takes a worker about 20 ms more, and cave culling takes the
page under 0.2 ms when a tile's added, or the camera turns.

On a 6th generation iPad, a tile takes a worker about 250 ms, and the page 2 to 4 ms. Panning across
tiles that aren't loaded, a few frames in every 20 seconds take 150 to 250 ms, but the page is free
for most of each, so the wait is in Safari. Adding one tile a frame, using 1 worker instead of 2,
and making textures ahead of time made no difference.

1. **Maybe have the service find the passages,** if they're still costly on cave maps. They don't
   depend on the visitor's settings, and they're a few bits for each section, so the service could
   work them out once, and send them with the tile. Leave meshing in the page, as a tile's faces
   are 10 to 20 times bigger than the tile as it's stored.

## Worlds

- **Support several game versions,** before the first release. Talk through how first. An
  up-to-date connector is released for each version that's supported, for Fabric to begin with,
  and later other platforms, e.g. NeoForge, Quilt, and Paper, as broadly as we can.
- **Upgrade stores,** from the first change after the first release to what's sent or stored
  (ADR 0005). `store.json` has the layout's version, and each step is tested against older data.
- **Label archived worlds, and list worlds properly,** when the page is made to feel more like
  Minecraft (step 7 of the plan). For now, they're a plain row of buttons.
- **Say whether a world's server is online,** with players (step 9). They need a message that's
  sent far more often than the clocks are now, which could carry the clocks too, maybe over SSE.
- **Choose what the service uses from each world** in its config (ADR 0010), e.g. `players: false`,
  as each of those comes, and hide maps by their IDs.

## The map

- **Coordinates of the block under the pointer.**

## Not decided

- A 3D view, e.g. a prototype in `lab/` with reliefs drawn as height maps past the tiles near the
  camera, and fog past that.
