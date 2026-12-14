package dev.seeruk.scry.connector.world;

import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static dev.seeruk.scry.connector.world.Grids.blockLight;
import static dev.seeruk.scry.connector.world.Grids.daylight;
import static org.junit.jupiter.api.Assertions.assertEquals;

public class LightTest {
    @BeforeAll
    static void startGame() {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
    }

    @Test
    void daylightGoesThroughWaterAtFullStrength() {
        final var grid = new Grids().fill(0, 1, 0, 15, 40, 15, Blocks.WATER).lit();

        assertEquals(15, daylight(grid, 8, 1, 8));
    }

    @Test
    void daylightStopsAtLava() {
        final var grid = new Grids().fill(-16, 20, -16, 31, 20, 31, Blocks.LAVA).lit();

        assertEquals(15, daylight(grid, 8, 21, 8));
        assertEquals(0, daylight(grid, 8, 19, 8));
    }

    @Test
    void daylightFadesUnderAnOverhang() {
        final var grid = new Grids().fill(0, 20, -16, 31, 20, 31, Blocks.STONE).lit();

        assertEquals(15, daylight(grid, -1, 19, 8));
        assertEquals(14, daylight(grid, 0, 19, 8));
        assertEquals(1, daylight(grid, 13, 19, 8));
        assertEquals(0, daylight(grid, 14, 19, 8));
    }

    @Test
    void daylightDoesNotSpreadFromUnexploredChunks() {
        // There's a roof over every chunk, other than the one that's unexplored
        final var grid = new Grids()
            .fill(-16, 20, -16, 31, 20, 31, Blocks.STONE)
            .fill(-16, 20, 0, -1, 20, 15, Blocks.AIR)
            .unexplored(new ChunkPos(-1, 0))
            .lit();

        assertEquals(0, daylight(grid, 0, 19, 8));
    }

    @Test
    void blocksGiveOffLightThatFades() {
        final var grid = new Grids().set(8, 10, 8, Blocks.TORCH).lit();

        assertEquals(14, blockLight(grid, 8, 10, 8));
        assertEquals(13, blockLight(grid, 8, 11, 8));
        assertEquals(11, blockLight(grid, 10, 11, 8));
    }

    @Test
    void blocksLightTheChunksNextToThem() {
        final var grid = new Grids().set(-1, 10, 8, Blocks.GLOWSTONE).lit();

        assertEquals(14, blockLight(grid, 0, 10, 8));
    }

    @Test
    void blockLightStopsAtSlabs() {
        final var grid = new Grids()
            .fill(-16, 10, -16, 31, 10, 31, Blocks.OAK_SLAB)
            .set(8, 11, 8, Blocks.GLOWSTONE)
            .lit();

        assertEquals(14, blockLight(grid, 8, 10, 8));
        assertEquals(0, blockLight(grid, 8, 9, 8));
    }

    @Test
    void lightGoesOverTheHighestBlock() {
        // The wall is as high as its section goes
        final var grid = new Grids()
            .fill(8, 0, -16, 8, 15, 31, Blocks.STONE)
            .set(7, 15, 8, Blocks.GLOWSTONE)
            .lit();

        assertEquals(11, blockLight(grid, 9, 15, 8));
    }
}
