package dev.seeruk.scry.connector.world;

import it.unimi.dsi.fastutil.ints.IntArrayList;
import it.unimi.dsi.fastutil.ints.IntList;
import net.minecraft.core.Direction;
import net.minecraft.core.SectionPos;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LevelChunkSection;

import java.util.Arrays;
import java.util.Map;

/**
 * The blocks of a {@link Tile} and the chunks around it, with the light on them, and what can be
 * seen of them, in arrays that are quick to go through. They're big, so a grid is meant to be
 * filled again for each tile.
 */
final class BlockGrid {
    // With a chunk on each side of the tile. That's as far as light spreads, so the light in the
    // tile is right, along with the light on the outside of its edges.
    private static final int WIDTH_IN_CHUNKS = Tile.WIDTH + 2;
    private static final int SECTION = 16;

    /** How many blocks wide the grid is, both ways. */
    static final int WIDTH = WIDTH_IN_CHUNKS * SECTION;
    /** How many blocks are in each layer. */
    static final int LAYER = WIDTH * WIDTH;

    private final BlockPalette palette = new BlockPalette();
    private final IntArrayList lights = new IntArrayList();
    private char[] blocks = new char[0];
    private byte[] light = new byte[0];
    private boolean[] seen = new boolean[0];
    private ChunkPos firstChunk = ChunkPos.ZERO;
    private int minY;
    private int height;

    /**
     * Fills the grid with a tile's blocks, and leaves it dark.
     *
     * @param tile The tile to fill it with.
     * @param chunks The explored chunks in the tile and around it.
     * @param world How high the tile's world goes.
     * @param highestY The highest Y to fill, so that everything above is air.
     */
    void fill(Tile tile, Map<ChunkPos, ChunkCopy> chunks, LevelHeightAccessor world, int highestY) {
        final var first = tile.firstChunk();
        firstChunk = new ChunkPos(first.x() - 1, first.z() - 1);
        minY = world.getMinY();
        final var highestSection = Math.min(highestSection(chunks, world), SectionPos.blockToSectionCoord(highestY));
        // A layer of sections that's only air goes on top, so light can spread over the top blocks
        height = (highestSection - world.getMinSectionY() + 2) * SECTION;

        final var size = height * LAYER;
        if (size > blocks.length) {
            blocks = new char[size];
            light = new byte[size];
            seen = new boolean[size];
        }
        Arrays.fill(blocks, 0, size, BlockPalette.AIR);
        Arrays.fill(light, 0, size, (byte) 0);
        lights.clear();
        palette.clear();

        for (var z = 0; z < WIDTH_IN_CHUNKS; z++) {
            for (var x = 0; x < WIDTH_IN_CHUNKS; x++) {
                final var chunk = chunks.get(new ChunkPos(firstChunk.x() + x, firstChunk.z() + z));
                if (chunk == null) {
                    fillUnexplored(x * SECTION, z * SECTION);
                } else {
                    fillChunk(x * SECTION, z * SECTION, chunk, world, highestY);
                }
            }
        }
    }

    private static int highestSection(Map<ChunkPos, ChunkCopy> chunks, LevelHeightAccessor world) {
        for (var y = world.getMaxSectionY(); y > world.getMinSectionY(); y--) {
            final var sectionY = y;
            if (chunks.values().stream().anyMatch(chunk -> hasBlocks(chunk.sections().get(sectionY)))) {
                return y;
            }
        }
        return world.getMinSectionY();
    }

    private static boolean hasBlocks(LevelChunkSection section) {
        return section != null && !section.hasOnlyAir();
    }

    private void fillUnexplored(int startX, int startZ) {
        for (var y = 0; y < height; y++) {
            for (var z = startZ; z < startZ + SECTION; z++) {
                final var start = index(startX, y, z);
                Arrays.fill(blocks, start, start + SECTION, BlockPalette.UNEXPLORED);
            }
        }
    }

    private void fillChunk(int startX, int startZ, ChunkCopy chunk, LevelHeightAccessor world, int highestY) {
        for (var sectionY = world.getMinSectionY(); sectionY <= world.getMaxSectionY(); sectionY++) {
            final var section = chunk.sections().get(sectionY);
            final var layers = Math.min(SECTION, highestY - SectionPos.sectionToBlockCoord(sectionY) + 1);
            if (layers > 0 && hasBlocks(section)) {
                fillSection(startX, (sectionY - world.getMinSectionY()) * SECTION, startZ, section, layers);
            }
        }
    }

    // Fills a section's lowest layers, leaving the rest as air
    private void fillSection(int startX, int startY, int startZ, LevelChunkSection section, int layers) {
        // Most blocks are the same as the last one, so it's quicker to only look up different ones
        BlockState last = null;
        var number = BlockPalette.AIR;
        for (var y = 0; y < layers; y++) {
            for (var z = 0; z < SECTION; z++) {
                var i = index(startX, startY + y, startZ + z);
                for (var x = 0; x < SECTION; x++, i++) {
                    final var state = section.getBlockState(x, y, z);
                    if (state != last) {
                        last = state;
                        number = palette.addIfNew(state);
                    }
                    blocks[i] = number;
                    if (palette.lightGiven(number) > 0) {
                        lights.add(i);
                    }
                }
            }
        }
    }

    /**
     * How far apart a block and the one next to it are in the grid's arrays.
     *
     * @param side The side that the other block is on, in the order of {@link Direction}.
     */
    static int step(int side) {
        return switch (side) {
            case 0 -> -LAYER;
            case 1 -> LAYER;
            case 2 -> -WIDTH;
            case 3 -> WIDTH;
            case 4 -> -1;
            case 5 -> 1;
            default -> throw new IllegalArgumentException("No side " + side);
        };
    }

    /**
     * Where a block is in the grid's arrays, from its position in the grid.
     */
    static int index(int x, int y, int z) {
        return (y * WIDTH + z) * WIDTH + x;
    }

    BlockPalette palette() {
        return palette;
    }

    /**
     * Every block's number in the {@link #palette()}. Only the first {@link #size()} are used.
     */
    char[] blocks() {
        return blocks;
    }

    /**
     * The light on every block, with daylight in the higher 4 bits, and light from other blocks in
     * the lower 4. Only the first {@link #size()} are used.
     */
    byte[] light() {
        return light;
    }

    /**
     * Whether each space can be seen from the sky, for surface maps. Only the first {@link #size()}
     * are used.
     */
    boolean[] seen() {
        return seen;
    }

    /**
     * Where the blocks that give off light are.
     */
    IntList lights() {
        return lights;
    }

    /**
     * How many blocks are in the grid.
     */
    int size() {
        return height * LAYER;
    }

    int height() {
        return height;
    }

    /**
     * The Y of the grid's lowest layer.
     */
    int minY() {
        return minY;
    }

    /**
     * The X of a chunk's west edge in the grid.
     */
    int startX(ChunkPos pos) {
        return (pos.x() - firstChunk.x()) * SECTION;
    }

    /**
     * The Z of a chunk's north edge in the grid.
     */
    int startZ(ChunkPos pos) {
        return (pos.z() - firstChunk.z()) * SECTION;
    }
}
