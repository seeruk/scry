# To do

What's next, in order. Scry isn't released yet, so any of these can change what's sent or stored,
and everything can be imported again.

## Releases

Like bundle's, but tailored to the connector, the service, and their two licences:

- **CI on every push and pull request,** building and testing the connector for every game version,
  the service, and the page, with `golangci-lint`.
- **Scripts for versions and changelogs,** to bump a version as a `-SNAPSHOT`, drop the
  `-SNAPSHOT` to release it, and name a changelog's Unreleased section after the version. Decide
  first whether the connector and the service share a version, or each has its own (they only
  share a format, ADR 0005).
- **A release workflow,** run on push, that releases each part at a version with no tag yet, with
  its changelog's section as the notes, and an attestation for each file:
  - a connector jar for each game version, e.g. `scry-fabric-0.1.0+26.4.jar`;
  - `scryd` for Linux, macOS, and Windows, on amd64 and arm64, with the page built in;
  - maybe a container image for the service.
- **Steps to check a release** in the README, with `gh attestation verify`, as bundle has.
- **Publish the connector on Modrinth** too, maybe.

## API

For other mods to put areas and markers on maps (ADR 0019), starting with Resource Zones' zones:

- **Build `scry-api` locally,** after deciding how areas get to the service, in an ADR and a
  format doc. It's in `connector/api/`, nested in each connector's jar, and published with
  `publishToMavenLocal`, and the connector, the service, and the page change with it. Resource
  Zones tries it out on a branch, until there's a version on Maven Central for bundle's CI to read.
- **Release `scry-api` on Maven Central,** as soon as Resource Zones works with it, so bundle's mods
  can be released against it. The release workflow releases it like the rest, at a version with no
  tag yet, signed with the key in its secrets.

## Worlds

- **Support older game versions and other platforms,** as broadly as we can (ADR 0015), e.g.
  NeoForge, Quilt, and Paper. A second platform starts by moving what doesn't depend on Fabric to
  a `common` branch.
- **Start every format at version 1,** just before the first release, and import everything
  fresh (ADR 0005).
- **Upgrade stores,** from the first change after the first release to what's sent or stored
  (ADR 0005). `store.json` has the layout's version, and each step is tested against older data.
- **Choose what the service uses from each world** in its config (ADR 0010), as each thing that
  can be turned off comes, and hide maps by their IDs.

## Not decided

- A 3D view, e.g. a prototype in `lab/` with reliefs drawn as height maps past the tiles near the
  camera, and fog past that.
