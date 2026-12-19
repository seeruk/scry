# To do

What's next, in order. Scry isn't released yet, so any of these can change what's sent or stored,
and everything can be imported again.

## Releases

Like bundle's, but tailored to the connector, the service, and their two licences:

- **One version for Scry** (ADR 0020), in a `VERSION` file at the top of the repo, which Gradle
  reads, and `scryd --version` prints. `CHANGELOG.md`, next to it, has what changed in the
  connector and the service, and how to upgrade.
- **Scripts for versions and changelogs,** e.g. `tools/bump-version.sh`, to bump the version as a
  `-SNAPSHOT`, drop the `-SNAPSHOT` to release it, and name the changelog's Unreleased section
  after the version.
- **A check in CI** that fails if a released version's tag is on another commit.
- **A release workflow,** run on push, that releases a version with no tag yet, with its changelog's
  section as the notes:
  - a connector jar for each line of the game (ADR 0015), e.g. `scry-fabric-0.1.0+26.4.jar`, with
    the asset exporter in it;
  - `scryd` for Linux, macOS, and Windows, on amd64 and arm64, with the page built in, in a
    `.tar.gz` (or a `.zip` for Windows) with its licence;
  - a container image of the service, `ghcr.io/seeruk/scry`, for amd64 and arm64, tagged with the
    version and its minor version, e.g. `0.1.0` and `0.1`;
  - `SHA256SUMS`, and an attestation for each file.
- **Steps to check a release** in the README, with `gh attestation verify`, as bundle has.
- **Install from releases in `docs/hosting.md`,** instead of building, with the container image
  as another way to run the service.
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
- **Upgrade stores,** from the first change after the first release to what's sent or stored
  (ADR 0005). `store.json` has the layout's version, and each step is tested against older data.
- **Choose what the service uses from each world** in its config (ADR 0010), as each thing that
  can be turned off comes, and hide maps by their IDs.

## Not decided

- Blocks added by mods, which have models and textures of their own.
- A 3D view, e.g. a prototype in `lab/` with reliefs drawn as height maps past the tiles near the
  camera, and fog past that.
