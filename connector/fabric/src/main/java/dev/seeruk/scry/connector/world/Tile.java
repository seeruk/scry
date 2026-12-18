package dev.seeruk.scry.connector.world;

import net.minecraft.world.level.ChunkPos;

import java.util.List;
import java.util.stream.Stream;

/**
 * A square of 8 by 8 chunks, with its position in tiles.
 */
public record Tile(int x, int z) {
    /** How many chunks wide a tile is. */
    public static final int WIDTH = 8;

    private static final int PER_REGION = ChunkPos.REGION_SIZE / WIDTH;

    /**
     * Every tile in a region.
     */
    public static Stream<Tile> inRegion(int regionX, int regionZ) {
        return Stream.iterate(0, i -> i < PER_REGION * PER_REGION, i -> i + 1)
            .map(i -> new Tile(regionX * PER_REGION + i % PER_REGION, regionZ * PER_REGION + i / PER_REGION));
    }

    /**
     * The tile that a chunk is in.
     */
    public static Tile containing(ChunkPos chunk) {
        return new Tile(Math.floorDiv(chunk.x(), WIDTH), Math.floorDiv(chunk.z(), WIDTH));
    }

    /**
     * The tile's chunks.
     */
    public List<ChunkPos> chunks() {
        return ChunkPos.rangeClosed(firstChunk(), lastChunk()).toList();
    }

    /**
     * The chunks that touch the outside of the tile, including its corners.
     */
    public List<ChunkPos> chunksAround() {
        final var first = new ChunkPos(firstChunk().x() - 1, firstChunk().z() - 1);
        final var last = new ChunkPos(lastChunk().x() + 1, lastChunk().z() + 1);
        return ChunkPos.rangeClosed(first, last).filter(pos -> !contains(pos)).toList();
    }

    /**
     * The tile's chunk that's furthest north and west.
     */
    public ChunkPos firstChunk() {
        return new ChunkPos(x * WIDTH, z * WIDTH);
    }

    private ChunkPos lastChunk() {
        return new ChunkPos(x * WIDTH + WIDTH - 1, z * WIDTH + WIDTH - 1);
    }

    private boolean contains(ChunkPos pos) {
        return containing(pos).equals(this);
    }
}
