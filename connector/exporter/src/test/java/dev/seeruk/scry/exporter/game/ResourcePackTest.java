package dev.seeruk.scry.exporter.game;

import dev.seeruk.scry.exporter.pack.AssetPack;
import net.minecraft.SharedConstants;
import net.minecraft.server.packs.PackType;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

public class ResourcePackTest {
    private static final int RED = 0xFFFF0000;
    private static final int BLUE = 0xFF0000FF;

    private static final String DIRT_TEXTURE = "assets/minecraft/textures/block/dirt.png";
    private static final String BLOCK_ATLAS = "assets/minecraft/atlases/blocks.json";

    @TempDir
    private Path folder;

    @BeforeAll
    static void startGame() {
        SharedConstants.tryDetectVersion();
    }

    @Test
    void usesTheTopPacksTextures() throws IOException {
        final var red = resourcePack("red");
        writeTexture(red, DIRT_TEXTURE, RED);
        final var blue = resourcePack("blue");
        writeTexture(blue, DIRT_TEXTURE, BLUE);

        assertEquals(RED, dirtColour(Export.assetPack(List.of(red, blue))));
        assertEquals(BLUE, dirtColour(Export.assetPack(List.of(blue, red))));
    }

    @Test
    void readsZips() throws IOException {
        final var red = resourcePack("red");
        writeTexture(red, DIRT_TEXTURE, RED);

        assertEquals(RED, dirtColour(Export.assetPack(List.of(zip(red)))));
    }

    @Test
    void usesNewModelsWithTheirOwnTexturesAndWeights() throws IOException {
        final var pack = resourcePack("new");
        writeTexture(pack, "assets/example/textures/block/new.png", BLUE);
        write(pack, "assets/example/models/block/new.json", """
            {"parent": "minecraft:block/cube_all", "textures": {"all": "example:block/new"}}
            """);
        write(pack, "assets/minecraft/blockstates/dirt.json", """
            {"variants": {"": [
              {"model": "example:block/new", "weight": 3},
              {"model": "minecraft:block/stone"}
            ]}}
            """);

        final var made = Export.assetPack(List.of(pack));

        final var dirt = AssetPacks.look(made, "minecraft:dirt", "");
        assertEquals(List.of(3, 1), dirt.variants().stream().map(AssetPack.Variant::weight).toList());
        assertEquals(BLUE, dirtColour(made));
    }

    @Test
    void onlyKeepsOneFrameOfTexturesThatArentAnimated() throws IOException {
        final var pack = resourcePack("still");
        writeTexture(pack, DIRT_TEXTURE, RED);
        write(pack, DIRT_TEXTURE + ".mcmeta", """
            {"animation": {"width": 16, "height": 8, "frames": [1]}}
            """);

        assertEquals(8, dirtImage(Export.assetPack(List.of(pack))).getHeight());
    }

    @Test
    void cutsTexturesOutOfOthers() throws IOException {
        final var pack = resourcePack("cut");
        writeTexture(pack, "assets/example/textures/sheet.png", RED, BLUE);
        write(pack, BLOCK_ATLAS, """
            {"sources": [{
              "type": "unstitch",
              "resource": "example:sheet",
              "divisor_x": 2,
              "divisor_y": 4,
              "regions": [{"sprite": "minecraft:block/dirt", "x": 1, "y": 1, "width": 1, "height": 3}]
            }]}
            """);

        final var dirt = dirtImage(Export.assetPack(List.of(pack)));

        assertEquals(List.of(8, 12), List.of(dirt.getWidth(), dirt.getHeight()));
        assertEquals(BLUE, dirt.getRGB(0, 0));
    }

    @Test
    void swapsTexturesColours() throws IOException {
        final var pack = resourcePack("swapped");
        writeTexture(pack, "assets/example/textures/block/plain.png", RED);
        writeTexture(pack, "assets/example/textures/palettes/plain.png", RED);
        writeTexture(pack, "assets/example/textures/palettes/blue.png", BLUE);
        write(pack, BLOCK_ATLAS, """
            {"sources": [{
              "type": "paletted_permutations",
              "textures": ["example:block/plain"],
              "palette_key": "example:plain",
              "permutations": {"blue": "example:blue"}
            }]}
            """);
        write(pack, "assets/minecraft/models/block/dirt.json", """
            {"parent": "minecraft:block/cube_all", "textures": {"all": "example:block/plain_blue"}}
            """);

        assertEquals(BLUE, dirtColour(Export.assetPack(List.of(pack))));
    }

    @Test
    void keepsTexturesWhenTheresNothingToCutNewOnesFrom() throws IOException {
        final var pack = resourcePack("missing");
        writeTexture(pack, DIRT_TEXTURE, RED);
        write(pack, BLOCK_ATLAS, """
            {"sources": [{
              "type": "unstitch",
              "resource": "example:missing",
              "regions": [{"sprite": "minecraft:block/dirt", "x": 0, "y": 0, "width": 1, "height": 1}]
            }]}
            """);

        assertEquals(RED, dirtColour(Export.assetPack(List.of(pack))));
    }

    @Test
    void refusesPacksThatArentThereOrArentPacks() throws IOException {
        final var empty = Files.createDirectory(folder.resolve("empty"));

        assertThrows(IOException.class, () -> Export.assetPack(List.of(folder.resolve("missing"))));
        assertThrows(IOException.class, () -> Export.assetPack(List.of(empty)));
    }

    private static int dirtColour(AssetPack pack) {
        return dirtImage(pack).getRGB(0, 0);
    }

    // The image on the first face of the first of dirt's models
    private static BufferedImage dirtImage(AssetPack pack) {
        final var face = AssetPacks.faces(pack, AssetPacks.look(pack, "minecraft:dirt", "")).getFirst();
        return pack.images().get(pack.blocks().textures().get(face.texture()).image());
    }

    private Path resourcePack(String name) throws IOException {
        final var pack = folder.resolve(name);
        final var format = SharedConstants.getCurrentVersion().packVersion(PackType.CLIENT_RESOURCES).major();
        write(pack, "pack.mcmeta", """
            {"pack": {"description": "A test", "min_format": %1$d, "max_format": %1$d}}
            """.formatted(format));
        return pack;
    }

    private static void write(Path pack, String path, String content) throws IOException {
        final var file = pack.resolve(path);
        Files.createDirectories(file.getParent());
        Files.writeString(file, content);
    }

    private static void writeTexture(Path pack, String path, int colour) throws IOException {
        writeTexture(pack, path, colour, colour);
    }

    private static void writeTexture(Path pack, String path, int left, int right) throws IOException {
        final var image = new BufferedImage(16, 16, BufferedImage.TYPE_INT_ARGB);
        for (var i = 0; i < 16 * 16; i++) {
            image.setRGB(i % 16, i / 16, i % 16 < 8 ? left : right);
        }
        final var file = pack.resolve(path);
        Files.createDirectories(file.getParent());
        ImageIO.write(image, "png", file.toFile());
    }

    private static Path zip(Path pack) throws IOException {
        final var zip = pack.resolveSibling(pack.getFileName() + ".zip");
        try (final var out = new ZipOutputStream(Files.newOutputStream(zip)); final var files = Files.walk(pack)) {
            for (final var file : files.filter(Files::isRegularFile).toList()) {
                out.putNextEntry(new ZipEntry(pack.relativize(file).toString().replace('\\', '/')));
                Files.copy(file, out);
            }
        }
        return zip;
    }
}
