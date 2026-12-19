# Scry's connectors

The mods that run on Minecraft servers, and send the [service](../service) what can be seen on their
maps, with the asset exporter, which makes asset packs.

## Building them

It needs [Java 25](https://adoptium.net). Build and test everything, for every game version that
`settings.gradle.kts` lists:

```sh
./gradlew build
```

The connector's jar for each game version is in `fabric/versions/<version>/build/libs`, e.g.
`scry-fabric-0.1.0-SNAPSHOT+26.4.1.jar`. `./gradlew releaseJars` copies the ones that are released,
for the first version of each line of the game, to `build/release`.

To build for one game version, name its project, e.g. `./gradlew :fabric:26.4.1:build`.

## The API

`api/` is the API for other mods, `dev.seeruk.scry:scry-api`, which each connector's jar has inside
it. It's one jar for every game version and platform, built for Java 21, with a version of its own
in `api/VERSION`. To try a change to it in another mod, publish it to the local Maven repository,
and have the mod read it from `mavenLocal()`:

```sh
./gradlew :api:publishToMavenLocal
```

The release workflow releases it on Maven Central once its version has no `-SNAPSHOT`, and no tag
yet, e.g. after `tools/bump-version.sh --api release`. Scry can only be released with a version of
the API that's released too.

## Licence

[MPL 2.0](LICENSE)
