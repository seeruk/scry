# To do

What's next, in order. Scry isn't released yet, so any of these can change what's sent or stored,
and everything can be imported again.

## Worlds

- **Support older game versions and other platforms,** as broadly as we can (ADR 0015), e.g.
  NeoForge, Quilt, and Paper. A second platform starts by moving what doesn't depend on Fabric to
  a `common` branch.
- **Start every format at version 1,** just before the first release, and import everything
  fresh (ADR 0005).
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
