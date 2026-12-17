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

stonecutter {
    create(rootProject) {
        branch("exporter") { versions(*gameVersions) }
        branch("fabric") { versions(*gameVersions) }
        vcsVersion = "26.4"
    }
}
