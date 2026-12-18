package dev.seeruk.scry.connector.world;

import net.minecraft.server.level.ServerLevel;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Optional;

/**
 * Reads what can be seen in tiles of a map. It must not be used on the server's main thread, or at
 * the same time as any reader that shares its {@link Workspace}, itself included.
 */
public final class TileReader {
    private static final int CHUNK_WIDTH = 16;
    private static final byte FULL_DAYLIGHT = (byte) 0xF0;

    private final ServerLevel level;
    private final MapKind kind;
    private final int highestY;
    private final ChunkReader reader;
    private final BlockGrid grid;
    private final Light light;
    private final Sight sight;

    /**
     * @param level The dimension that the map is of.
     * @param kind The kind of map.
     * @param cutAbove The Y that everything above is left out of the map, if there is one. On a
     *     cave map, the roof over the highest caves under it is left out too.
     * @param workspace Where to work tiles out.
     * @param showsBanners Whether named banners are read, or left out of every tile.
     */
    public TileReader(
        ServerLevel level, MapKind kind, Optional<Integer> cutAbove, Workspace workspace, boolean showsBanners
    ) {
        this.level = level;
        this.kind = kind;
        this.highestY = cutAbove.orElseGet(() -> highestY(level, kind));
        this.reader = new ChunkReader(level, showsBanners);
        this.grid = workspace.grid;
        this.light = workspace.light;
        this.sight = workspace.sight;
    }

    // The highest Y on a map with no cut
    private static int highestY(ServerLevel level, MapKind kind) {
        // A roof goes up to the top of the dimension's logical height. What's on top of it, e.g. a
        // path on the Nether's roof, isn't in the caves below, so it's left out of cave maps too.
        if (kind == MapKind.CAVE) {
            return level.getMinY() + level.dimensionType().logicalHeight() - 1;
        }
        return level.getMaxY();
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
        grid.fill(tile, chunks, level, highestY);
        if (kind == MapKind.CAVE) {
            Roofs.remove(grid, highestY);
        }
        light.fill(grid);
        if (kind == MapKind.SURFACE) {
            sight.fill(grid);
        }

        final var biomes = new Biomes(chunks, level, level.getSeed());
        return explored.stream().map(chunk -> visible(chunk, biomes)).toList();
    }

    private VisibleChunk visible(ChunkCopy chunk, Biomes biomes) {
        final var blocks = ChunkSight.blocks(grid, chunk.pos(), kind);
        final var spaces = ChunkSight.light(grid, chunk.pos(), blocks);
        // Dimensions with no day or night, like the Nether and the End, look as they do in daylight
        if (level.dimensionType().hasFixedTime()) {
            for (var i = 0; i < spaces.length; i++) {
                spaces[i] |= FULL_DAYLIGHT;
            }
        }
        return new VisibleChunk(
            chunk.pos(), blocks, spaces, biomesSeen(chunk, blocks, biomes), Banners.visible(chunk, blocks)
        );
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
