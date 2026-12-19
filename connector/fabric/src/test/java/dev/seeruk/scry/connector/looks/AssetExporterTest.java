package dev.seeruk.scry.connector.looks;

import dev.seeruk.scry.connector.service.Formats;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.jar.JarInputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class AssetExporterTest {
    @TempDir
    private Path folder;

    @Test
    void passesOnTheResourcePacksInOrder() throws IOException, InterruptedException {
        final var top = resourcePack("top.zip", "a");
        final var bottom = resourcePack("bottom.zip", "b");

        final var arguments = Files.readAllLines(export("1", top, bottom));

        assertTrue(arguments.contains("--accept-eula"));
        assertEquals(
            List.of("--resource-pack", top.toString(), "--resource-pack", bottom.toString()),
            arguments.subList(arguments.indexOf("--resource-pack"), arguments.size() - 1)
        );
    }

    @Test
    void onlyMakesAnotherPackWhenSomethingHasChanged() throws IOException, InterruptedException {
        final var resourcePack = resourcePack("pack.zip", "a");
        final var first = export("1", resourcePack);
        final var made = Files.getLastModifiedTime(first);

        assertEquals(first, export("1", resourcePack));
        assertEquals(made, Files.getLastModifiedTime(first));

        resourcePack("pack.zip", "b");
        final var second = export("1", resourcePack);
        assertNotEquals(first, second);
        assertFalse(Files.exists(first), "Kept a pack that's out of date");

        assertNotEquals(second, export("2", resourcePack));
    }

    @Test
    void saysWhyItFailed() throws IOException {
        final var broken = resourcePack("broken.zip", "a");

        final var error = assertThrows(IOException.class, () -> export("1", broken));
        assertTrue(error.getMessage().contains("It's broken"), error.getMessage());
    }

    @Test
    void failsWithoutOneOfItsResourcePacks() {
        assertThrows(IOException.class, () -> export("1", folder.resolve("missing.zip")));
    }

    @Test
    void comesWithTheConnector() throws IOException {
        try (final var jar = new JarInputStream(new ByteArrayInputStream(AssetExporter.bundled()))) {
            assertEquals(
                "dev.seeruk.scry.exporter.Main", jar.getManifest().getMainAttributes().getValue("Main-Class")
            );
        }
    }

    @Test
    void makesAssetPacksInTheFormatThatTheConnectorSends() throws Exception {
        final var jar = Files.write(folder.resolve("asset-exporter.jar"), AssetExporter.bundled());
        try (final var loader = new URLClassLoader(new URL[]{jar.toUri().toURL()}, null)) {
            final var assetPack = loader.loadClass("dev.seeruk.scry.exporter.pack.AssetPack");
            assertEquals(Formats.ASSET_PACK, assetPack.getField("FORMAT").getInt(null));
        }
    }

    private Path export(String version, Path... resourcePacks) throws IOException, InterruptedException {
        return new AssetExporter(FakeExporter.jar(version), folder.resolve("scry"), List.of(resourcePacks)).export();
    }

    private Path resourcePack(String name, String contents) throws IOException {
        return Files.writeString(folder.resolve(name), contents);
    }
}
