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

## Licence

[MPL 2.0](LICENSE)
