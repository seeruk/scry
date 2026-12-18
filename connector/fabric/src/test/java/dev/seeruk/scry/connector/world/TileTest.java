package dev.seeruk.scry.connector.world;

import net.minecraft.world.level.ChunkPos;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class TileTest {
    @Test
    void regionsAreSplitIntoTilesWithEveryChunkOnce() {
        final var chunks = Tile.inRegion(-1, 2).flatMap(tile -> tile.chunks().stream()).toList();

        assertEquals(32 * 32, chunks.size());
        assertEquals(
            ChunkPos.rangeClosed(new ChunkPos(-32, 64), new ChunkPos(-1, 95)).collect(Collectors.toSet()),
            new HashSet<>(chunks)
        );
    }

    @Test
    void chunksAreInTheTileThatHasThem() {
        assertEquals(new Tile(-1, 0), Tile.containing(new ChunkPos(-1, 7)));
        assertEquals(new Tile(1, -2), Tile.containing(new ChunkPos(8, -9)));
    }

    @Test
    void chunksAroundAreARingOutsideTheTile() {
        final var around = new Tile(-1, 0).chunksAround();

        assertEquals(10 * 10 - 8 * 8, around.size());
        assertTrue(around.contains(new ChunkPos(-9, -1)), "Left out a corner");
        assertTrue(around.contains(new ChunkPos(0, 3)), "Left out an edge");
    }
}
