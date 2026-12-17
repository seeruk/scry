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

## Servers

- **Show several servers in one service,** before the page is made to feel more like Minecraft
  (step 7 of the plan), as what's stored is cheaper to change before the first release (ADR 0005).
  Then a world can carry on in a new server, e.g. for a new season, with the old one still shown.
  Rewrite ADR 0006 when it's done.
  - Each server has its own maps, clocks, and asset pack, kept apart in the store, and in the
    service's and the page's addresses.
  - Each server's connector has a key of its own, set in the service's config, which says which
    server it's sending for.
  - The page lists maps grouped by server, newest first, and loads the server's asset pack when it
    switches to one. Places only carry over between maps of the same server.
  - A finished server is still shown, as its connector left it. Its maps need a fixed time of day,
    as its clocks stop.
  - Past worlds are imported by running them on a server with the connector, as the test worlds
    are now.

## The map

- **Coordinates of the block under the pointer.**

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

- A 3D view, e.g. a prototype in `lab/` with reliefs drawn as height maps past the tiles near the
  camera, and fog past that.
