package dev.seeruk.scry.exporter.pack;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipFile;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class AssetPackWriterTest {
    @TempDir
    private Path folder;

    @Test
    void writesEveryPartOfThePack() throws IOException {
        final var file = folder.resolve("new/assets.zip");

        AssetPackWriter.write(pack(Map.of("textures/0.png", image())), file);

        try (final var zip = new ZipFile(file.toFile())) {
            final var details = readJson(zip, "pack.json");
            assertEquals("1.0", details.get("minecraft").getAsString());
            final var texture = readJson(zip, "blocks.json").getAsJsonArray("textures").get(0).getAsJsonObject();
            assertEquals("textures/0.png", texture.get("image").getAsString());
            assertEquals(0xFF123456, ImageIO.read(zip.getInputStream(zip.getEntry("textures/0.png"))).getRGB(0, 0));
        }
    }

    @Test
    void writesTheSameFileWhateverOrderImagesAreIn() throws IOException {
        final var images = new LinkedHashMap<String, BufferedImage>();
        images.put("textures/0.png", image());
        images.put("textures/1.png", image());
        final var reversed = new LinkedHashMap<>(images.reversed());

        AssetPackWriter.write(pack(images), folder.resolve("first.zip"));
        AssetPackWriter.write(pack(reversed), folder.resolve("second.zip"));

        assertArrayEquals(
            Files.readAllBytes(folder.resolve("first.zip")), Files.readAllBytes(folder.resolve("second.zip"))
        );
    }

    @Test
    void doesntSayWhenItWasWritten() throws IOException {
        final var file = folder.resolve("assets.zip");

        AssetPackWriter.write(pack(Map.of()), file);

        try (final var zip = new ZipFile(file.toFile())) {
            assertTrue(zip.stream().allMatch(entry -> entry.getTimeLocal().getYear() == 1980));
        }
    }

    private static JsonObject readJson(ZipFile zip, String path) throws IOException {
        final var reader = new InputStreamReader(zip.getInputStream(zip.getEntry(path)), StandardCharsets.UTF_8);
        return JsonParser.parseReader(reader).getAsJsonObject();
    }

    private static BufferedImage image() {
        final var image = new BufferedImage(1, 1, BufferedImage.TYPE_INT_ARGB);
        image.setRGB(0, 0, 0xFF123456);
        return image;
    }

    private static AssetPack pack(Map<String, BufferedImage> images) {
        final var texture = new AssetPack.Texture("example:block/one", "textures/0.png", 1, 1, null);
        return new AssetPack(
            new AssetPack.Details(AssetPack.FORMAT, "1.0", List.of()),
            new AssetPack.Blocks(Map.of(), List.of(), List.of(), List.of(), Map.of(), List.of(texture)),
            images
        );
    }
}
