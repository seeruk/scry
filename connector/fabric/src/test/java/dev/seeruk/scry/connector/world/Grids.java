package dev.seeruk.scry.connector.world;

import net.minecraft.core.BlockPos;
import net.minecraft.core.SectionPos;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LevelChunkSection;
import net.minecraft.world.level.chunk.PalettedContainer;
import net.minecraft.world.level.chunk.Strategy;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Makes lit grids for tests, from blocks placed in the tile at 0, 0. Every chunk is explored, other
 * than any that are left out.
 */
final class Grids {
    static final LevelHeightAccessor HEIGHT = LevelHeightAccessor.create(0, 64);
    static final ChunkPos CHUNK = new ChunkPos(0, 0);

    private static final Strategy<BlockState> BLOCKS = Strategy.createForBlockStates(Block.BLOCK_STATE_REGISTRY);

    private final Map<ChunkPos, ChunkCopy> chunks = new HashMap<>();

    Grids() {
        final var tile = new Tile(0, 0);
        tile.chunks().forEach(this::addChunk);
        tile.chunksAround().forEach(this::addChunk);
    }

    private void addChunk(ChunkPos pos) {
        final var sections = new HashMap<Integer, LevelChunkSection>();
        for (var y = HEIGHT.getMinSectionY(); y <= HEIGHT.getMaxSectionY(); y++) {
            final var blocks = new PalettedContainer<>(Blocks.AIR.defaultBlockState(), BLOCKS);
            sections.put(y, new LevelChunkSection(blocks, null));
        }
        chunks.put(pos, new ChunkCopy(pos, sections, Optional.empty(), Map.of()));
    }

    Grids unexplored(ChunkPos pos) {
        chunks.remove(pos);
        return this;
    }

    Grids set(int x, int y, int z, Block block) {
        return set(x, y, z, block.defaultBlockState());
    }

    Grids set(int x, int y, int z, BlockState state) {
        chunks.get(ChunkPos.containing(new BlockPos(x, y, z)))
            .sections()
            .get(SectionPos.blockToSectionCoord(y))
            .setBlockState(x & 15, y & 15, z & 15, state);
        return this;
    }

    /**
     * Fills everything between two corners, which are both included.
     */
    Grids fill(int fromX, int fromY, int fromZ, int toX, int toY, int toZ, Block block) {
        return fill(fromX, fromY, fromZ, toX, toY, toZ, block.defaultBlockState());
    }

    Grids fill(int fromX, int fromY, int fromZ, int toX, int toY, int toZ, BlockState state) {
        for (var y = fromY; y <= toY; y++) {
            for (var z = fromZ; z <= toZ; z++) {
                for (var x = fromX; x <= toX; x++) {
                    set(x, y, z, state);
                }
            }
        }
        return this;
    }

    BlockGrid lit() {
        return lit(HEIGHT.getMaxY());
    }

    BlockGrid lit(int highestY) {
        final var grid = new BlockGrid();
        grid.fill(new Tile(0, 0), chunks, HEIGHT, highestY);
        new Light().fill(grid);
        return grid;
    }

    BlockGrid litAndSeen() {
        return litAndSeen(HEIGHT.getMaxY());
    }

    /**
     * Fills a grid, lights it, and works out what can be seen from the sky in it.
     */
    BlockGrid litAndSeen(int highestY) {
        final var grid = lit(highestY);
        new Sight().fill(grid);
        return grid;
    }

    /**
     * Fills a grid, and lights it, with the roof taken off above {@code topY}.
     */
    BlockGrid roofless(int topY) {
        final var grid = new BlockGrid();
        grid.fill(new Tile(0, 0), chunks, HEIGHT, topY);
        Roofs.remove(grid, topY);
        new Light().fill(grid);
        return grid;
    }

    /**
     * The visible blocks in the {@link #CHUNK} on a surface map.
     */
    List<VisibleBlock> visible() {
        return visible(MapKind.SURFACE, HEIGHT.getMaxY());
    }

    /**
     * The visible blocks in the {@link #CHUNK} on a kind of map, which everything above
     * {@code highestY} is left out of.
     */
    List<VisibleBlock> visible(MapKind kind, int highestY) {
        return ChunkSight.blocks(litAndSeen(highestY), CHUNK, kind);
    }

    static int daylight(BlockGrid grid, int x, int y, int z) {
        return light(grid, x, y, z) >> 4 & 15;
    }

    static int blockLight(BlockGrid grid, int x, int y, int z) {
        return light(grid, x, y, z) & 15;
    }

    static boolean seen(BlockGrid grid, int x, int y, int z) {
        return grid.seen()[indexOf(grid, x, y, z)];
    }

    private static int light(BlockGrid grid, int x, int y, int z) {
        return grid.light()[indexOf(grid, x, y, z)];
    }

    private static int indexOf(BlockGrid grid, int x, int y, int z) {
        return BlockGrid.index(grid.startX(CHUNK) + x, y - grid.minY(), grid.startZ(CHUNK) + z);
    }
}
