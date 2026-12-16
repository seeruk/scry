# To do

What's next, in order. Scry isn't released yet, so any of these can change what's sent or stored,
and everything can be imported again.

## Loading tiles

1. **Time each step of loading a tile,** on a store imported with the current connector: reading,
   meshing, finding passages, and uploading, plus cave culling's flood each frame while the camera
   moves. Profile meshing too, as it's the slowest step (150 to 380 ms a tile on the older, bigger
   tiles). The rest of this list depends on what it finds.
2. **A pool of workers,** up to about 4, as phones have few fast cores. Today one worker builds
   every tile in turn, so the last of the 6 that can be loading at once can wait 1 to 2 seconds.
   Each worker can build the block looks from `blocks.json` itself, as only the page needs the
   atlas's pixels.
3. **Size `MAX_BYTES` by device,** e.g. halve it when `navigator.deviceMemory` is low, so phones
   don't lose the map's graphics. Fix the comment in `tiles.ts` while there: a tile's about 4 MB on
   the graphics chip now, not 5 to 15.
4. **Drop stale requests:** skip reading and meshing a tile that's left the view (and its margin)
   while it waited.
5. **Leave out faces that point down** when the page builds a tile. Both views always look down, so
   they're never drawn, and they're about a tenth of the faces. Do it in the page, not the
   connector, so they're still there if there's ever a 3D view.
6. **Maybe skip cave culling on surface maps,** if the timing shows finding passages or the flood
   costs much. On surface maps it hides nothing now, as the connector already leaves out what no
   view can see. The page would need each map's kind. It still matters on cave maps.
7. **Maybe have the service find the passages,** if the timing shows finding them costs much on cave
   maps. They don't depend on the visitor's settings, and they're a few bits for each section, so
   the service could work them out once, and send them with the tile. Leave meshing in the page, as
   a tile's faces are 10 to 20 times bigger than the tile as it's stored.
8. **Maybe upload a tile at a time,** spread over frames, if the timing shows frames are late when
   several tiles finish at once.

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

- Coordinates of the block under the pointer.
- Walls along a tile's edges while the tile next to it is still loading. Without them, the bits of
  cave a tile keeps show through the gap.
- Smaller faces (16 bytes each), or merging flat runs of faces into one. Both save memory, but cost
  something in how maps look.
- Occlusion queries.
- A 3D view, e.g. a prototype in `lab/` with reliefs drawn as height maps past the tiles near the
  camera, and fog past that.
