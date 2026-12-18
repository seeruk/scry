package dev.seeruk.scry.exporter.game;

import dev.seeruk.scry.exporter.pack.AssetPack;
import net.minecraft.client.resources.DefaultPlayerSkin;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Block;
import org.joml.Vector3f;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.awt.image.BufferedImage;
import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class ExportTest {
    // These use the game that Loom downloads, with none of its native libraries, as they can't be
    // relied on. Making a pack takes a few seconds, so they share one.

    private static final List<String> EVERY_SIDE = List.of("down", "up", "north", "south", "west", "east");

    private static AssetPack pack;

    @BeforeAll
    static void makePack() throws IOException {
        pack = Export.assetPack(List.of());
    }

    @Test
    void hasEveryBlockState() {
        final var states = pack.blocks().blocks().values().stream().mapToInt(Map::size).sum();

        assertEquals(Block.BLOCK_STATE_REGISTRY.size(), states);
    }

    @Test
    void hasNoMissingTextures() {
        final var names = pack.blocks().textures().stream().map(AssetPack.Texture::name).toList();

        assertFalse(names.contains("minecraft:missingno"));
    }

    @Test
    void hasAnImageForEveryTexture() {
        for (final var texture : pack.blocks().textures()) {
            final var image = pack.images().get(texture.image());
            assertNotNull(image, texture.name());
            assertEquals(0, image.getWidth() % texture.width(), texture.name());
            assertEquals(0, image.getHeight() % texture.height(), texture.name());
        }
    }

    @Test
    void keepsEachOfABlocksRandomModels() {
        final var look = AssetPacks.look(pack, "minecraft:grass_block", "snowy=false");

        assertTrue(look.variants().size() > 1);
    }

    @Test
    void keepsTintsThatDependOnTheBiome() {
        final var look = AssetPacks.look(pack, "minecraft:grass_block", "snowy=false");
        final var top = AssetPacks.faces(pack, look).stream()
            .filter(face -> Objects.equals(face.cull(), "up"))
            .findFirst()
            .orElseThrow();

        assertEquals("grass", look.tints().get(top.tint()));
        assertEquals("water", pack.blocks().fluids().get("minecraft:water").tint());
    }

    @Test
    void worksOutTintsThatDependOnTheState() {
        final var state = "east=side,north=side,power=%d,south=side,west=side";
        final var off = AssetPacks.look(pack, "minecraft:redstone_wire", state.formatted(0));
        final var on = AssetPacks.look(pack, "minecraft:redstone_wire", state.formatted(15));

        assertEquals(off.variants(), on.variants());
        assertNotEquals(off.tints(), on.tints());
    }

    @Test
    void recordsModelsDrawnByCode() {
        final var chest = AssetPacks.look(pack, "minecraft:chest", "facing=north,type=single,waterlogged=false");

        assertEquals(Set.of("minecraft:entity/chest/normal"), AssetPacks.textures(pack, chest));
    }

    @Test
    void recordsWhetherFacesDrawnByCodeHaveHoles() {
        final var chest = AssetPacks.look(pack, "minecraft:chest", "facing=north,type=single,waterlogged=false");

        assertTrue(AssetPacks.faces(pack, chest).stream().allMatch(face -> face.layer().equals("solid")));
    }

    @Test
    void joinsPartsDrawnByCodeToTheRestOfTheModel() {
        final var bell = AssetPacks.look(pack, "minecraft:bell", "attachment=floor,facing=north,powered=false");

        final var textures = AssetPacks.textures(pack, bell);
        assertTrue(textures.contains("minecraft:entity/bell/bell_body"));
        assertTrue(textures.size() > 1);
    }

    @Test
    void saysWhichSidesHideWhatsBehindThem() {
        assertEquals(EVERY_SIDE, AssetPacks.look(pack, "minecraft:stone", "").hides());
        final var slab = AssetPacks.look(pack, "minecraft:stone_slab", "type=bottom,waterlogged=false");
        assertEquals(List.of("down"), slab.hides());
        assertEquals(List.of(), AssetPacks.look(pack, "minecraft:glass", "").hides());
    }

    @Test
    void saysWhichSidesAreHiddenByTheSameBlock() {
        assertEquals(List.of(), AssetPacks.look(pack, "minecraft:stone", "").joins());
        assertEquals(EVERY_SIDE, AssetPacks.look(pack, "minecraft:glass", "").joins());
    }

    @Test
    void ordersCornersAnticlockwiseFromTheFront() {
        for (final var face : AssetPacks.faces(pack, AssetPacks.look(pack, "minecraft:stone", ""))) {
            final var first = corner(face, 0);
            final var normal = corner(face, 1).sub(first).cross(corner(face, 2).sub(first));

            assertEquals(face.cull(), Direction.getApproximateNearest(normal.x, normal.y, normal.z).getName());
        }
    }

    @Test
    void leavesOutFacesWithNoArea() {
        for (final var face : pack.blocks().faces()) {
            assertTrue(Set.copyOf(face.corners()).size() > 2, face.toString());
        }
    }

    @Test
    void onlyDarkensTheCornersOfBlocksThatDontGiveOffLight() {
        final var stone = AssetPacks.faces(pack, AssetPacks.look(pack, "minecraft:stone", ""));
        final var glowstone = AssetPacks.faces(pack, AssetPacks.look(pack, "minecraft:glowstone", ""));

        assertTrue(stone.stream().allMatch(AssetPack.Face::ambientOcclusion));
        assertTrue(glowstone.stream().noneMatch(AssetPack.Face::ambientOcclusion));
    }

    @Test
    void fullyLightsBlocksThatGlow() {
        final var stone = AssetPacks.faces(pack, AssetPacks.look(pack, "minecraft:stone", ""));
        final var magma = AssetPacks.faces(pack, AssetPacks.look(pack, "minecraft:magma_block", ""));

        assertTrue(stone.stream().allMatch(face -> face.light() == 0));
        assertTrue(magma.stream().allMatch(face -> face.light() == 15));
    }

    @Test
    void hasTheDefaultSkinsInTheOrderTheGamePicksThemFrom() throws IOException {
        try (final var resources = GameResources.open(List.of())) {
            for (var i = 0; i < 3; i++) {
                // A UUID's hashCode() is its two halves XORed together, so this one's is i
                final var picked = DefaultPlayerSkin.get(new UUID(0, i)).body().texturePath();
                final var expected = Images.read(resources.getResourceOrThrow(picked));
                final var image = pack.images().get("skins/" + i + ".png");

                assertNotNull(image, "skin " + i);
                assertArrayEquals(pixels(expected), pixels(image), "skin " + i);
            }
        }
    }

    private static int[] pixels(BufferedImage image) {
        return image.getRGB(0, 0, image.getWidth(), image.getHeight(), null, 0, image.getWidth());
    }

    private static Vector3f corner(AssetPack.Face face, int index) {
        final var corner = face.corners().get(index);
        return new Vector3f(corner.get(0), corner.get(1), corner.get(2));
    }
}
