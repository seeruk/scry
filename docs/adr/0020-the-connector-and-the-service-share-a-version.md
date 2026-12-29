# The connector and the service share a version

Scry has one version, e.g. `0.1.0`, for its connectors and its service, released together from
`main` (see ADR 0005), and tagged `v0.1.0`. It's in a `VERSION` file at the top of the repo, which
the connector's build and the service's both read. `CHANGELOG.md`, next to it, has what changed in
each part, and how to upgrade. A connector's jar adds the line of the game it's for, e.g.
`scry-fabric-0.1.0+26.4.jar` (see ADR 0015). Each release also includes `release-meta.json`, with
its artifacts, container image digest, and supported connector format versions (from
`scryd -formats`), for `mods.seeruk.dev`.

Between releases, the version is the next one as a `-SNAPSHOT`, e.g. `0.2.0-SNAPSHOT`, so nothing
built from `main` can be mistaken for a release. Once the connector or the service has changed
since a release, CI fails until the version's moved on.

The version doesn't say which connectors work with which service. The formats do that, each with a
version of its own, and the connector checks them when the server starts (see ADR 0005). So an owner
can run a connector and a service of different versions, as long as the service is the newer one.

The API for other mods keeps a version of its own (see ADR 0019), as mods build against it, so it
only changes when the API does.

## Consequences

- Each release has a new version of every part, even one that hasn't changed, so its changelog
  says when one hasn't.
- The connectors and the service are released by one tag, so the release workflow only has two
  versions to check for a tag: Scry's, and the API's (see ADR 0019).

## Considered Options

- **A version each for the connector and the service**: each would only change when it did, but
  owners would have to work out which versions go together, and there'd be two changelogs, and two
  sets of tags, to keep apart.
