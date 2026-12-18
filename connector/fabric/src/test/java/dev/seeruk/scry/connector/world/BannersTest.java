package dev.seeruk.scry.connector.world;

import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;

public class BannersTest {
    @Test
    void findsTheNamedBannersAmongTheVisibleBlocks() {
        final var pos = new ChunkPos(2, 3);
        final var names = Map.<BlockPos, Component>of(
            pos.getBlockAt(1, 64, 0), Component.literal("Home"),
            // This one's hidden, so its block isn't visible
            pos.getBlockAt(3, 64, 0), Component.literal("Base")
        );
        final var chunk = new ChunkCopy(pos, Map.of(), Optional.empty(), names);
        final var blocks = List.of(
            block(0, Blocks.STONE.defaultBlockState()),
            block(1, Blocks.WALL_BANNER.lightBlue().defaultBlockState()),
            block(2, Blocks.BANNER.red().defaultBlockState())
        );
        assertEquals(List.of(new VisibleBanner(1, "light_blue", "Home")), Banners.visible(chunk, blocks));
    }

    @Test
    void trimsNames() {
        assertEquals(Optional.of("Home"), Banners.shownName(Component.literal("  Home ")));
    }

    @Test
    void leavesOutNamesWithOnlySpaces() {
        assertEquals(Optional.empty(), Banners.shownName(Component.literal("   ")));
    }

    @Test
    void keepsNamesThatFit() {
        final var name = "a".repeat(Banners.MAX_NAME_LENGTH);
        assertEquals(Optional.of(name), Banners.shownName(Component.literal(name)));
    }

    @Test
    void cutsLongerNamesToFit() {
        final var name = Banners.shownName(Component.literal("a".repeat(Banners.MAX_NAME_LENGTH + 1))).orElseThrow();
        assertEquals("a".repeat(Banners.MAX_NAME_LENGTH - 1) + "…", name);
    }

    // Emoji are two chars each in Java, so cutting by chars could split one
    @Test
    void cutsNamesByCharacterNotByChar() {
        final var name = Banners.shownName(Component.literal("🚩".repeat(Banners.MAX_NAME_LENGTH + 1))).orElseThrow();
        assertEquals("🚩".repeat(Banners.MAX_NAME_LENGTH - 1) + "…", name);
    }

    private static VisibleBlock block(int x, BlockState state) {
        return new VisibleBlock(x, 64, 0, state, 0, 0, 0);
    }
}
