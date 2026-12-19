# One repo, with two licences

Everything is in this repo, in two folders that don't share code, so they're easy to split up later
if we need to. Their licences depend on what they run with:

- **`connector/` is under the MPL 2.0**, with the connectors and the asset exporter. They run along
  with Minecraft's own code, and other mods use the API, so they need a licence that allows both.
  It's what my other mods use too.
- **`service/` is under the AGPL 3.0**, with the service and the web page it serves. Anyone can run
  it, but if they change it and run it for other people, they have to share their changes.

`main` has the newest version of everything. Connectors are released from it for each version of
the game that Scry supports (see ADR 0015), so worlds on older versions still send the newest
formats. The service is only ever released from `main` too, and every part has the same version
(see ADR 0020).

From the first release on, the service keeps working with older connectors, as servers don't all
update at once. It converts what they send to the newest formats as it arrives, and upgrades what
it's stored when it starts, a version at a time, so the page only ever reads the newest. An upgrade
fills in what an older format didn't have as well as it can, and each one is tested against what
older versions stored. Importing a world again gives back anything that it couldn't.

The service only reads up to the newest versions that it knows, so it's updated before the
connectors. Each connector checks first, with `GET /connector/formats`, which has the newest version
of each format that the service reads, by name, e.g. `{"chunks": 1, "status": 1}`. If the service
is too old for any of the connector's formats, or doesn't say, the connector logs which formats the
service needs updating for, and sends nothing until the server restarts. Anything sent in a version
that the service doesn't read gets a 415, saying the newest it does, which the connector logs.

Until the first release, what's sent and stored changes as decisions are made, and everything's
imported again, so nothing's kept for older connectors. Every format starts at version 1 in the
first release.

## Consequences

- Code can't be moved from `service/` to `connector/` without thinking about its licence. That's
  only simple while I've written all of it.
- Until the first release, changing what's sent means importing every world again.
- After it, the service has to be updated before the connectors, or they send nothing.

## Considered Options

- **The AGPL for everything**: simpler, but a connector runs as one program with Minecraft, which
  isn't under a compatible licence, and mods using the API would have the same problem.
- **MIT for everything**: simpler still, but someone could make a closed version of the service, and
  charge for it.
- **A repo for each**: it'd suit the licences and the branches, but there's a lot that'll change on
  both sides at once early on. If we split them, the docs stay here, and the connector moves to a
  `scry-connector` repo.
