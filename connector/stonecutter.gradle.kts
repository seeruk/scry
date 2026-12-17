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
