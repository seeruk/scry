package dev.seeruk.scry.connector.world;

import net.minecraft.SharedConstants;
import net.minecraft.core.Direction;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class RoofsTest {
    // Every test is in a world that's stone up to 63, the top of the world, and looks for gaps from
    // there unless it says otherwise
    private static final int ROOF_TOP = 63;
    private static final int UP = 1 << Direction.UP.ordinal();

    @BeforeAll
    static void startGame() {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
    }

    @Test
    void cutsColumnsAtTheTopOfTheirHighestGap() {
        final var visible = visible(stone().fill(0, 20, 0, 15, 29, 15, Blocks.AIR));

        assertEquals(16 * 16, visible.size());
        for (final var block : visible) {
            assertEquals(19, block.y());
            assertEquals(UP, block.sides());
        }
    }

    @Test
    void leavesInPocketsSmallerThanTheGap() {
        final var grids = stone().fill(0, 20, 0, 15, 29, 15, Blocks.AIR).fill(0, 50, 0, 15, 52, 15, Blocks.AIR);

        for (final var block : visible(grids)) {
            assertEquals(19, block.y());
        }
    }

    @Test
    void cutsColumnsWithNoGapAsHighAsTheNearestWithOne() {
        final var grids = stone().fill(0, 20, 0, 3, 29, 15, Blocks.AIR).fill(12, 20, 0, 15, 39, 15, Blocks.AIR);

        final var visible = visible(grids);
        assertTrue(hasTop(visible, 5, 29, 8), "Cut next to the lower gap");
        assertTrue(hasTop(visible, 10, 39, 8), "Cut next to the higher gap");
    }

    @Test
    void looksForGapsUnderTheTopItsGiven() {
        final var grids = stone().fill(0, 20, 0, 15, 29, 15, Blocks.AIR).fill(0, 40, 0, 15, 49, 15, Blocks.AIR);

        final var visible = ChunkSight.blocks(grids.roofless(35), Grids.CHUNK, MapKind.CAVE);
        assertEquals(16 * 16, visible.size());
        for (final var block : visible) {
            assertEquals(19, block.y());
        }
    }

    @Test
    void leavesColumnsOpenToTheSkyAsTheyAre() {
        final var grids = stone().fill(-16, 41, -16, 143, ROOF_TOP, 143, Blocks.AIR);

        for (final var block : visible(grids)) {
            assertEquals(40, block.y());
        }
    }

    @Test
    void keepsTheRoofWhereNoColumnInReachHasAGap() {
        for (final var block : visible(stone())) {
            assertEquals(ROOF_TOP, block.y());
        }
    }

    private static Grids stone() {
        return new Grids().fill(-16, 0, -16, 143, ROOF_TOP, 143, Blocks.STONE);
    }

    private static List<VisibleBlock> visible(Grids grids) {
        return ChunkSight.blocks(grids.roofless(ROOF_TOP), Grids.CHUNK, MapKind.CAVE);
    }

    private static boolean hasTop(List<VisibleBlock> visible, int x, int y, int z) {
        return visible.stream().anyMatch(block -> block.x() == x && block.y() == y && block.z() == z
            && (block.sides() & UP) != 0);
    }
}
