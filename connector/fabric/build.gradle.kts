import java.time.Duration

plugins {
    `java-library`

    alias(libs.plugins.loom)
}

// Scry's version, shared with the service (see ADR 0020), and the game version it's built for
val scryVersion = providers.fileContents(rootProject.layout.projectDirectory.file("../VERSION")).asText.get().trim()
version = "$scryVersion+${sc.current.version}"

base {
    archivesName = "scry-fabric"
}

val assetExporter = configurations.dependencyScope("assetExporter")
val assetExporterJar = configurations.resolvable("assetExporterJar") {
    extendsFrom(assetExporter.get())
    isTransitive = false
    attributes {
        attribute(Usage.USAGE_ATTRIBUTE, objects.named(Usage.JAVA_RUNTIME))
    }
}

dependencies {
    minecraft("com.mojang:minecraft:${sc.current.version}")
    implementation(libs.fabric.loader)
    implementation("net.fabricmc.fabric-api:fabric-api:${sc.properties["deps.fabric_api"]}")

    implementation(libs.snakeyaml.engine)
    include(libs.snakeyaml.engine)

    // A mod of its own, nested in the jar, so other mods can depend on it (ADR 0019)
    implementation(project(":api"))
    include(project(":api"))

    assetExporter(project(":exporter:${sc.current.project}"))

    testImplementation(libs.fabric.loader.junit)
}

fabricApi {
    configureTests {
        createSourceSet = true
        modId = "scry-gametest"
        enableGameTests = true
        enableClientGameTests = false
    }
}

java {
    toolchain.languageVersion = JavaLanguageVersion.of(libs.versions.java.get().toInt())
}

tasks.withType<JavaCompile>().configureEach {
    options.release = libs.versions.java.get().toInt()
}

tasks.withType<ProcessResources>().configureEach {
    val properties = mapOf(
        "version" to project.version.toString(),
        "minecraft" to sc.properties["mod.minecraft"],
    )
    inputs.properties(properties)

    filesMatching("fabric.mod.json") {
        expand(properties)
    }
}

// The connector runs the asset exporter as a process of its own, so it's kept whole
tasks.processResources {
    from(assetExporterJar) {
        into("scry")
        rename { "asset-exporter.jar" }
    }
}

tasks.jar {
    from(rootProject.file("LICENSE"))
}

tasks.test {
    useJUnitPlatform()
}

// A mod that only the test worlds' server has, which puts areas on the maps of the worlds that
// `make.sh` makes through the API, as another mod would
val testWorlds = sourceSets.create("testWorlds") {
    compileClasspath += sourceSets.main.get().compileClasspath + sourceSets.main.get().output
    runtimeClasspath += sourceSets.main.get().runtimeClasspath + sourceSets.main.get().output
}

// Only `make.sh` runs it, so the build checks that it still compiles
tasks.check {
    dependsOn(testWorlds.classesTaskName)
}

// A server for making the test worlds with, apart from the one in run/. Every game version shares
// it, as a server would when it's updated.
loom {
    mods {
        register("scry-test-worlds") {
            sourceSet(testWorlds)
        }
    }
    runs {
        register("testWorlds") {
            server()
            source(testWorlds)
            runDir("../../build/test-worlds")
            ideConfigGenerated(false)
        }
    }
}

// Each run starts with a fresh world, so nothing's left over from the last one
val deleteGameTestWorld = tasks.register<Delete>("deleteGameTestWorld") {
    delete(layout.buildDirectory.dir("run/gameTest/world"))
}
tasks.named { it == "runGameTest" }.configureEach {
    dependsOn(deleteGameTestWorld)
    usesService(gradle.sharedServices.registrations.getByName("gameTestSlots").service)
    // A run takes a minute or two, so one that's still going after this has a test that's stuck
    timeout = Duration.ofMinutes(10)
}
