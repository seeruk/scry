# To do

What's next, in order. Scry isn't released yet, so any of these can change what's sent or stored,
and everything can be imported again.

## Releases

- **Publish the connector on Modrinth** too, maybe, from the release workflow.

## API

For other mods to put areas on maps (ADR 0019 and ADR 0021), starting with Resource Zones' zones,
with markers later:

- **Send, keep, and serve layers,** as `docs/layer-format.md` says. The connector sends them all
  when the server starts and whenever one changes, with a game test that sets a layer from a test
  mod. The service keeps them in a file, serves them, and tells pages when they change. Both
  configs can hide them, and the service's can set a layer's name and colour again, by its ID.
- **Try `scry-api` in Resource Zones,** on a branch, read from the local Maven repository, until
  there's a version on Maven Central for bundle's CI to read.
- **Draw areas on the page,** on the ground as `lab/prototype-map` does, in both views and in
  reliefs. Mods' layers go in the layers popover, and pointing at an area or tapping it shows its
  name and description. The test worlds get a scene with areas.
- **Release `scry-api` on Maven Central,** as soon as Resource Zones works with it, so bundle's mods
  can be released against it. The release workflow releases it at a version with no tag yet,
  tagged apart from Scry's, e.g. `api-v0.1.0`, signed with the key in its secrets.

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
- A 3D view, e.g. a prototype in `lab/` with reliefs drawn as height maps past the tiles near the
  camera, and fog past that.
