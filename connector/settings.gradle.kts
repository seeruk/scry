rootProject.name = "scry-connector"

pluginManagement {
    repositories {
        maven("https://maven.fabricmc.net/") { name = "Fabric" }
        mavenCentral()
        gradlePluginPortal()
    }
}

plugins {
    id("dev.kikugie.stonecutter") version "0.10.1"
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

// The game versions everything's built for. Only the first version of each line of the game (e.g.
// 26.4) is released, and its later versions are only built to test that its jars work on them.
val gameVersions = arrayOf("26.4", "26.4.1")
// The first version of each line, which are released (ADR 0015). A line that's split, as its jar
// doesn't work on a later version, has that version added here.
val releasedVersions = listOf("26.4")
require(releasedVersions.all { it in gameVersions }) {
    "Every released version has to be in gameVersions: $releasedVersions"
}
gradle.extra["releasedVersions"] = releasedVersions

// The API for other mods, which is one jar for every game version and platform (ADR 0019)
include("api")

stonecutter {
    create(rootProject) {
        branch("exporter") { versions(*gameVersions) }
        branch("fabric") { versions(*gameVersions) }
        vcsVersion = "26.4"
    }
}
