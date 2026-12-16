package dev.seeruk.scry.connector.world;

import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static dev.seeruk.scry.connector.world.Grids.seen;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class SightTest {
    @BeforeAll
    static void startGame() {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
    }

    @Test
    void seesUnderAnOverhangAsFarAsALineDownAt30DegreesGoes() {
        // A roof 3 blocks over the ground, from 0 to 20 along X, and right across the grid along Z,
        // so lines can only get under it from the west and east
        final var grid = new Grids()
            .fill(-16, 0, -16, 143, 10, 143, Blocks.STONE)
            .fill(0, 14, -16, 20, 14, 143, Blocks.STONE)
            .litAndSeen();

        assertTrue(seen(grid, 5, 11, 8));
        assertFalse(seen(grid, 6, 11, 8));
        assertFalse(seen(grid, 14, 11, 8));
        assertTrue(seen(grid, 15, 11, 8));
    }

    @Test
    void seesOnlyALittleWayAlongATunnelFromTheFootOfAShaft() {
        // A shaft down from the surface at 0, 0, to a tunnel two blocks high going east. No line at
        // 30° gets down the shaft, but paths can go straight down it, then across.
        final var grid = new Grids()
            .fill(-16, 0, -16, 31, 10, 31, Blocks.STONE)
            .fill(0, 2, 0, 0, 10, 0, Blocks.AIR)
            .fill(1, 2, 0, 15, 3, 0, Blocks.AIR)
            .litAndSeen();

        assertTrue(seen(grid, 4, 2, 0));
        assertFalse(seen(grid, 5, 2, 0));
    }
}
