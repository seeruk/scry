package dev.seeruk.scry.connector.world;

import net.minecraft.server.level.ServerLevel;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;

/**
 * Reads what can be seen in tiles of a surface map. It must not be used on the server's main
 * thread, or on several threads at once.
 */
public final class TileReader {
    private static final int CHUNK_WIDTH = 16;

    private final ServerLevel level;
    private final ChunkReader reader;
    private final BlockGrid grid = new BlockGrid();
    private final Light light = new Light();

    public TileReader(ServerLevel level) {
        this.level = level;
        this.reader = new ChunkReader(level);
    }

    /**
     * Reads the tile's explored chunks, including any with nothing that can be seen.
     */
    public List<VisibleChunk> read(Tile tile) throws InterruptedException {
        final var chunks = new HashMap<>(reader.read(tile.chunks()));
        if (chunks.isEmpty()) {
            return List.of();
        }

        final var explored = List.copyOf(chunks.values());
        chunks.putAll(reader.read(tile.chunksAround()));
        grid.fill(tile, chunks, level);
        light.fill(grid);

        final var biomes = new Biomes(chunks, level, level.getSeed());
        return explored.stream().map(chunk -> visible(chunk, biomes)).toList();
    }

    private VisibleChunk visible(ChunkCopy chunk, Biomes biomes) {
        final var blocks = ChunkSight.blocks(grid, chunk.pos());
        final var spaces = ChunkSight.light(grid, chunk.pos(), blocks);
        return new VisibleChunk(chunk.pos(), blocks, spaces, biomesSeen(chunk, blocks, biomes));
    }

    private List<String> biomesSeen(ChunkCopy chunk, List<VisibleBlock> blocks, Biomes biomes) {
        final var highest = new int[CHUNK_WIDTH * CHUNK_WIDTH];
        // Columns with nothing to see use the biome at the bottom of the world
        Arrays.fill(highest, level.getMinY());
        for (final var block : blocks) {
            // They go from the bottom up, so the last is the highest
            highest[block.z() * CHUNK_WIDTH + block.x()] = block.y();
        }

        final var found = new ArrayList<String>();
        for (var i = 0; i < highest.length; i++) {
            final var x = chunk.pos().getBlockX(i % CHUNK_WIDTH);
            final var z = chunk.pos().getBlockZ(i / CHUNK_WIDTH);
            found.add(biomes.at(chunk, x, highest[i], z).getRegisteredName());
        }
        return found;
    }
}
