# To do

What's next, in order. Scry isn't released yet, so any of these can change what's sent or stored,
and everything can be imported again.

## Loading tiles

Timed on the HermitCraft store, on an M3 Max, for the 36 tiles around spawn: a worker takes about
50 ms to mesh a tile, 20 ms to find its passages, and 4 ms to read it. Uploading a tile takes 0.3 ms
of the page's time, and cave culling under 0.2 ms when a tile's added, or the camera turns.

1. **Maybe skip finding passages on surface maps.** Cave culling hides nothing there now, as the
   connector already leaves out what no view can see, and finding them is over a quarter of a
   worker's time on a tile. The connector would need to send each map's kind, which it only has in
   its config now. It still matters on cave maps.
2. **Maybe have the service find the passages,** if they're still costly on cave maps. They don't
   depend on the visitor's settings, and they're a few bits for each section, so the service could
   work them out once, and send them with the tile. Leave meshing in the page, as a tile's faces
   are 10 to 20 times bigger than the tile as it's stored.

## Tidying up

- **Remove what's kept only for older connectors,** as nothing has to read what they sent until the
  first release (ADR 0005). Then import the test worlds again, and check them in both views.
  - Chunk format version 1, which had no fluids' corners: reading it in the service
    (`internal/chunk`) and the page (`tile/message.ts`), their tests of it, and the level tops the
    page draws for fluids without corners (`addFluid` in `tile/mesh.ts`, and its test). Only read
    the newest version.
  - The Overworld-only map list in `internal/maplist` (`older`), used before a connector sends one.
  - Maps without `lighting`: make it required in `internal/maplist`, and drop the page's fallback
    to full daylight in `map/lighting.ts`.
  - What `docs/chunk-format.md` says about these, and about the clocks and darkness that older
    connectors didn't send.

## Not decided

- Dropping stale requests, i.e. skipping a tile that's left the view while it waited. With the pool
  of workers, at most 6 tiles wait, shared between them, so one that's stale only holds the others
  up a little. It's only worth it if moving around on phones feels slow.
- Coordinates of the block under the pointer.
- Walls along a tile's edges while the tile next to it is still loading. Without them, the bits of
  cave a tile keeps show through the gap.
- Merging flat runs of faces into one. It saves memory, but costs something in how maps look.
- Occlusion queries.
- A 3D view, e.g. a prototype in `lab/` with reliefs drawn as height maps past the tiles near the
  camera, and fog past that.
