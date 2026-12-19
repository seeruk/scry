plugins {
    `java-library`

    alias(libs.plugins.loom)
}

// Scry's version, shared with the service (see ADR 0020), and the game version it's built for
val scryVersion = providers.fileContents(rootProject.layout.projectDirectory.file("../VERSION")).asText.get().trim()
version = "$scryVersion+${sc.current.version}"

base {
    archivesName = "scry-exporter"
}

// Libraries that go in the jar. They're needed before the game's been downloaded, which has its own
// copies of most things.
val bundled = configurations.dependencyScope("bundled")
val bundledJars = configurations.resolvable("bundledJars") {
    extendsFrom(bundled.get())
    isTransitive = false
}

configurations.implementation {
    extendsFrom(bundled.get())
}

dependencies {
    minecraft("com.mojang:minecraft:${sc.current.version}")
    // Loom marks the game's classes with annotations from this, though nothing uses them
    compileOnly(libs.fabric.loader)

    bundled(libs.gson)

    testImplementation(libs.junit.jupiter)
    testRuntimeOnly(libs.junit.launcher)
}

java {
    toolchain.languageVersion = JavaLanguageVersion.of(libs.versions.java.get().toInt())
}

tasks.withType<JavaCompile>().configureEach {
    options.release = libs.versions.java.get().toInt()
}

// This only works with the version of the game it's built for, so it's told which that is
tasks.processResources {
    val versions = mapOf("minecraft" to sc.current.version)
    inputs.properties(versions)

    filesMatching("exporter.properties") {
        expand(versions)
    }
}

tasks.jar {
    manifest {
        attributes("Main-Class" to "dev.seeruk.scry.exporter.Main")
    }

    from(bundledJars.map { jars -> jars.map { zipTree(it) } }) {
        exclude("META-INF/**", "module-info.class")
    }
    from(rootProject.file("LICENSE"))
}

tasks.test {
    useJUnitPlatform()

    // Mojang has no native libraries for some servers (e.g. Linux on ARM), so the asset exporter
    // can't use any. Without them here, a test fails if it does.
    classpath = classpath.filter { !it.name.contains("natives") }
}
