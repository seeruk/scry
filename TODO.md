# To do

What's next, in order.

## Worlds

- **Support older game versions and other platforms,** as broadly as we can (ADR 0015), e.g.
  NeoForge, Quilt, and Paper. A second platform starts by moving what doesn't depend on Fabric to
  a `common` branch.
- **Upgrade stores,** from the first change after the first release to what's sent or stored
  (ADR 0005). `store.json` has the layout's version, and each step is tested against older data.
- **Choose what the service uses from each world** in its config (ADR 0010), as each thing that
  can be turned off comes, and hide maps by their IDs.

## Not decided

- Blocks added by mods, which have models and textures of their own.
- Markers from other mods, added through the API like their areas (ADR 0021).
- Publishing the connector on Modrinth.
- A 3D view, e.g. a prototype in `lab/` with reliefs drawn as height maps past the tiles near the
  camera, and fog past that.
