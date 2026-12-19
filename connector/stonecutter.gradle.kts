// Loom is loaded once here, so every game version's projects share it
plugins {
    alias(libs.plugins.loom) apply false
}

stonecutter active "26.4"

/**
 * The slots that game tests run in. It does nothing itself, but Gradle can limit how many tasks use
 * a service at once, across every game version.
 */
abstract class GameTestSlots : BuildService<BuildServiceParameters.None>

// Each game test run starts a whole server, using several threads, so only a few run at once
gradle.sharedServices.registerIfAbsent("gameTestSlots", GameTestSlots::class) {
    maxParallelUsages = 4
}

val releasedVersions: List<String> by gradle.extra

// Copies the connector's jar for each released version to `build/release`
tasks.register<Sync>("releaseJars") {
    for (version in releasedVersions) {
        from(project(":fabric:$version").tasks.named("jar"))
    }
    into(layout.buildDirectory.dir("release"))
}
