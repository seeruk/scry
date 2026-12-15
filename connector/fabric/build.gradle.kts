plugins {
    `java-library`

    alias(libs.plugins.loom)
}

group = "dev.seeruk.scry"
version = "0.1.0"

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
    minecraft(libs.minecraft)
    implementation(libs.fabric.loader)
    implementation(libs.fabric.api)

    implementation(libs.snakeyaml.engine)
    include(libs.snakeyaml.engine)

    assetExporter(project(":exporter"))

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
    val version = project.version.toString()
    inputs.property("version", version)

    filesMatching("fabric.mod.json") {
        expand("version" to version)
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

// A server for making the test worlds with, apart from the one in run/
loom {
    runs {
        register("testWorlds") {
            server()
            runDir("build/test-worlds")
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
}
