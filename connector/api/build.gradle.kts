import com.vanniktech.maven.publish.JavaLibrary
import com.vanniktech.maven.publish.JavadocJar
import com.vanniktech.maven.publish.SourcesJar

plugins {
    `java-library`

    alias(libs.plugins.maven.publish)
}

// The API's version, which is apart from Scry's (see ADR 0019)
version = providers.fileContents(layout.projectDirectory.file("VERSION")).asText.get().trim()

base {
    archivesName = "scry-api"
}

repositories {
    mavenCentral()
}

dependencies {
    testImplementation(libs.junit.jupiter)
    testRuntimeOnly(libs.junit.launcher)
}

java {
    toolchain.languageVersion = JavaLanguageVersion.of(libs.versions.java.get().toInt())
}

tasks.withType<JavaCompile>().configureEach {
    options.release = libs.versions.api.java.get().toInt()
}

tasks.processResources {
    val properties = mapOf("version" to project.version.toString())
    inputs.properties(properties)

    filesMatching("fabric.mod.json") {
        expand(properties)
    }
}

tasks.jar {
    from(rootProject.file("LICENSE"))
}

tasks.test {
    useJUnitPlatform()
}

// Released versions are signed with the key in the Gradle properties `signingInMemoryKey` and
// `signingInMemoryKeyPassword`, but snapshots aren't, so they can be published to the local Maven
// repository without it. Publishing to Maven Central needs a token in `mavenCentralUsername` and
// `mavenCentralPassword`.
mavenPublishing {
    publishToMavenCentral()
    signAllPublications()

    coordinates("dev.seeruk.scry", "scry-api", version.toString())
    configure(JavaLibrary(javadocJar = JavadocJar.Javadoc(), sourcesJar = SourcesJar.Sources()))

    pom {
        name = "Scry API"
        description = "For other mods to put things on Scry's live web maps of Minecraft servers"
        url = "https://github.com/seeruk/scry"
        licenses {
            license {
                name = "MPL-2.0"
                url = "https://www.mozilla.org/en-US/MPL/2.0/"
            }
        }
        developers {
            developer {
                id = "seeruk"
                name = "Elliot Wright"
                url = "https://github.com/seeruk"
            }
        }
        scm {
            url = "https://github.com/seeruk/scry"
            connection = "scm:git:https://github.com/seeruk/scry.git"
            developerConnection = "scm:git:ssh://git@github.com/seeruk/scry.git"
        }
    }
}
