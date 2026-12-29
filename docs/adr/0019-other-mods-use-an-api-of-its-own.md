# Other mods use an API of its own

Other mods put things on maps through Scry's API, e.g. Resource Zones' zones as areas, in a layer of
their own. The API is a small jar, `scry-api`, in `connector/api/`, under the MPL 2.0
(see ADR 0005). It doesn't use the game or any platform, so one jar works with every game version
and platform (see ADR 0015), and it has its own version, apart from the connector's. Each
connector's jar has it nested inside, as a mod of its own on Fabric, so owners still install one
jar. Mods only compile against it, and check its version, not the connector's.

A mod sets everything in its own layers whenever they change, and Scry sends what it's given (see
ADR 0021). Only the mod knows which of its things are secret, so leaving them out is up to it (see
ADR 0007).

The API's released on Maven Central, as `dev.seeruk.scry:scry-api`, so other mods can build against
it with no repository or login of their own. Its releases are tagged apart from Scry's
(see ADR 0020), e.g. `api-v0.1.0`, and also published as a GitHub Release with its jar,
`SHA256SUMS`, `release-meta.json`, and an attestation. While it's being built, it's published to
the local Maven repository, with `publishToMavenLocal`, and mods trying it out read it from there.

## Consequences

- Mods pass the game's things as plain values, e.g. a dimension as its ID (`minecraft:overworld`),
  and an outline as the x and z of its blocks.
- It's built for Java 21, which older game versions run on, so mods for them can use it too.
- It refuses what the format doesn't allow, e.g. a name that's too long, so a mod's mistakes are
  found while it's being made, not on the map.
- Its layers are kept in its jar, so mods can set them at any time, whether or not the connector's
  started yet. They're only kept while the game runs, so mods set them each time a server starts.
- Mods only break when the API changes, not whenever the connector does.
- Scry is only released with a version of the API that's released too, as its connectors have the
  API inside them.
- A version on Maven Central can't be changed or removed, so a mistake in one is fixed in the next.
- Mods can only be released against a version on Maven Central, as their release workflows can't
  read anyone's local repository.
- Releasing the API needs the `dev.seeruk` namespace on Maven Central, a key to sign with, and a
  token to upload with.

## Considered Options

- **The API in the connector's jar**: there'd be nothing else to build, but mods would compile
  against the whole connector, for one game version, and could break with each release of it.
- **The game's own types in the API** (e.g. `ResourceKey<Level>`): Fabric mods could pass what they
  already have, but there'd be a jar for each game version and platform, built with Stonecutter.
- **GitHub Packages**: it'd suit the release workflow, but reading from it needs a token, even for
  public packages.
- **Modrinth's Maven repository**: it only has mods published on Modrinth, so mods would get the
  whole connector, for one game version.
- **A composite build** (`includeBuild`) while it's being built: there'd be nothing to publish, but
  each mod's build would load the connector's whole Stonecutter build.
