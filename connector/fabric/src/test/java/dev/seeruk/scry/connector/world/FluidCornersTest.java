package dev.seeruk.scry.connector.world;

import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.LiquidBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class FluidCornersTest {
    // A source of water's height, 8 ninths of a block, in steps
    private static final int SOURCE = 227;

    @BeforeAll
    static void startGame() {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
    }

    @Test
    void keepsAStillPoolLevel() {
        final var grids = pool().fill(2, 10, 2, 8, 10, 8, Blocks.WATER);

        assertEquals(corners(SOURCE, SOURCE, SOURCE, SOURCE), cornersAt(grids, 4, 10, 4));
        // Against the pool's walls too, as they count for nothing
        assertEquals(corners(SOURCE, SOURCE, SOURCE, SOURCE), cornersAt(grids, 2, 10, 2));
    }

    @Test
    void fillsBlocksWithMoreOfTheFluidAbove() {
        // A column of water, standing on the pool's wall
        final var grids = pool().fill(0, 11, 0, 0, 12, 0, Blocks.WATER);

        assertEquals(corners(255, 255, 255, 255), cornersAt(grids, 0, 11, 0));
    }

    @Test
    void slopesDownTowardsWhereItFlows() {
        final var grids = pool()
            .set(4, 10, 4, Blocks.WATER)
            .set(5, 10, 4, flowing(2));
        final var source = cornersAt(grids, 4, 10, 4);
        final var flowing = cornersAt(grids, 5, 10, 4);

        // They meet, so there's no gap between them
        assertEquals(source >>> 8 & 0xFF, flowing & 0xFF);
        assertEquals(source >>> 24, flowing >>> 16 & 0xFF);
        assertTrue((flowing >>> 8 & 0xFF) < (flowing & 0xFF), "Not lower on the side it flows to");
    }

    @Test
    void givesWaterInOtherBlocksCornersToo() {
        final var fence = Blocks.OAK_FENCE.defaultBlockState().setValue(BlockStateProperties.WATERLOGGED, true);
        final var grids = pool().fill(2, 10, 2, 8, 10, 8, Blocks.WATER).set(4, 10, 4, fence);

        assertEquals(corners(SOURCE, SOURCE, SOURCE, SOURCE), cornersAt(grids, 4, 10, 4));
    }

    @Test
    void givesOtherBlocksNoCorners() {
        assertEquals(0, cornersAt(pool(), 4, 8, 4));
    }

    // A pool with stone walls and a floor, with its water to be added from 2, 2 to 8, 8
    private static Grids pool() {
        return new Grids().fill(0, 8, 0, 10, 10, 10, Blocks.STONE).fill(2, 9, 2, 8, 10, 8, Blocks.AIR);
    }

    private static BlockState flowing(int level) {
        return Blocks.WATER.defaultBlockState().setValue(LiquidBlock.LEVEL, level);
    }

    private static int cornersAt(Grids grids, int x, int y, int z) {
        return grids.visible().stream()
            .filter(block -> block.x() == x && block.y() == y && block.z() == z)
            .findFirst()
            .orElseThrow()
            .fluidCorners();
    }

    private static int corners(int northWest, int northEast, int southWest, int southEast) {
        return northWest | northEast << 8 | southWest << 16 | southEast << 24;
    }
}
