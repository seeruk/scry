package dev.seeruk.scry.connector.world;

import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.RenderShape;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.NoteBlockInstrument;
import net.minecraft.world.level.material.Fluids;

import java.util.ArrayList;
import java.util.BitSet;
import java.util.List;

/**
 * Finds what can be seen of a chunk on a map, in a {@link BlockGrid}, which must be lit. On a
 * surface map, what can be seen from the sky must have been worked out too.
 */
final class ChunkSight {
    private static final int CHUNK_WIDTH = 16;
    // With a space on each side of the chunk
    private static final int SPACES_WIDTH = CHUNK_WIDTH + 2;
    private static final int SIDES = 6;
    private static final int DAYLIGHT = 0xF0;

    private ChunkSight() {}

    /**
     * Finds the chunk's visible blocks, in the order of a {@link VisibleChunk}. On a surface map,
     * they include {@link VisibleBlock#DARKNESS} where what can be seen into ends.
     *
     * @param grid The chunk's blocks, and those around it.
     * @param pos The chunk's position.
     * @param kind The kind of map that it's on.
     */
    static List<VisibleBlock> blocks(BlockGrid grid, ChunkPos pos, MapKind kind) {
        final var blocks = new ArrayList<VisibleBlock>();
        for (var y = 0; y < grid.height(); y++) {
            for (var z = 0; z < CHUNK_WIDTH; z++) {
                final var start = BlockGrid.index(grid.startX(pos), y, grid.startZ(pos) + z);
                for (var x = 0; x < CHUNK_WIDTH; x++) {
                    final var sides = visibleSides(grid, start + x, kind);
                    if (sides != 0) {
                        final var behind = kind == MapKind.SURFACE ? sidesBehindWhatsSeenInto(grid, start + x) : 0;
                        blocks.add(block(grid, start + x, x, y, z, sides | behind));
                        continue;
                    }
                    final var darkSides = kind == MapKind.SURFACE ? darkSides(grid, start + x) : 0;
                    if (darkSides != 0) {
                        blocks.add(new VisibleBlock(x, grid.minY() + y, z, VisibleBlock.DARKNESS, darkSides, 0, 0));
                    }
                }
            }
        }
        return blocks;
    }

    // A side can be seen if the space next to it is open, or on a surface map, if it can be seen over
    // a fluid there, unless the block there covers it. On a surface map, the edge of the explored
    // world only shows the sides of blocks that are solid, or open themselves, so darkness takes the
    // place of the rest of a cave's insides there.
    private static int visibleSides(BlockGrid grid, int i, MapKind kind) {
        final var palette = grid.palette();
        final var block = grid.blocks()[i];
        if (block == BlockPalette.AIR || isNeverDrawn(palette.state(block))) {
            return 0;
        }
        final var isHiddenAtEdge = kind == MapKind.SURFACE
            && !palette.state(block).isSolidRender()
            && !isOpen(grid, i, kind);

        var sides = 0;
        for (var side = 0; side < SIDES; side++) {
            final var nextIndex = i + BlockGrid.step(side);
            if (!isOpen(grid, nextIndex, kind) && !(kind == MapKind.SURFACE && isSeenOverFluid(grid, nextIndex))) {
                continue;
            }
            final var next = grid.blocks()[nextIndex];
            if (next == BlockPalette.UNEXPLORED && isHiddenAtEdge) {
                continue;
            }
            if (!isJoined(palette, block, next, side) && !palette.covers(next, opposite(side))) {
                sides |= 1 << side;
            }
        }
        return sides;
    }

    // Whether a space only has a fluid in it, with an open space above, so what's next to it can be
    // seen over its surface. That's for lava, which isn't open itself, as it stops daylight and
    // sight.
    private static boolean isSeenOverFluid(BlockGrid grid, int i) {
        if (i < 0 || i + BlockGrid.LAYER >= grid.size()) {
            return false;
        }
        return isOnlyFluid(grid.palette().state(grid.blocks()[i])) && isOpen(grid, i + BlockGrid.LAYER, MapKind.SURFACE);
    }

    // Which other sides of a visible block face a space that isn't open, but whose inside can be
    // seen, e.g. the floor under tall grass where daylight stops. They're seen through it, so
    // they're drawn too, leaving no gap behind it. The space's light is already sent, as its
    // inside can be seen, so they give nothing away.
    private static int sidesBehindWhatsSeenInto(BlockGrid grid, int i) {
        final var palette = grid.palette();
        final var block = grid.blocks()[i];
        final var size = grid.height() * BlockGrid.LAYER;
        var sides = 0;
        for (var side = 0; side < SIDES; side++) {
            final var next = i + BlockGrid.step(side);
            if (next < 0 || next >= size || isOpen(grid, next, MapKind.SURFACE)) {
                continue;
            }
            final var nextSides = visibleSides(grid, next, MapKind.SURFACE);
            if (nextSides == 0 || !isInsideVisible(grid, next, nextSides)) {
                continue;
            }
            final var nextBlock = grid.blocks()[next];
            if (!isJoined(palette, block, nextBlock, side) && !palette.covers(nextBlock, opposite(side))) {
                sides |= 1 << side;
            }
        }
        return sides;
    }

    // Which sides of a space that can't be seen into face one that can, leaving out any that the
    // block there covers. Darkness goes there, so what's behind it can't be seen through, e.g. past
    // where a cave stops being seen, or behind tinted glass.
    private static int darkSides(BlockGrid grid, int i) {
        if (isOpen(grid, i, MapKind.SURFACE)) {
            return 0;
        }
        final var size = grid.height() * BlockGrid.LAYER;
        var sides = 0;
        for (var side = 0; side < SIDES; side++) {
            final var next = i + BlockGrid.step(side);
            if (next < 0 || next >= size || !isSeenInto(grid, next)) {
                continue;
            }
            if (!grid.palette().covers(grid.blocks()[next], opposite(side))) {
                sides |= 1 << side;
            }
        }
        return sides;
    }

    // Whether a space on a surface map can be seen into: if it's open, or it has a visible block that
    // doesn't fill it, e.g. tall grass or tinted glass
    private static boolean isSeenInto(BlockGrid grid, int i) {
        if (isOpen(grid, i, MapKind.SURFACE)) {
            return true;
        }
        return !grid.palette().state(grid.blocks()[i]).isSolidRender() && visibleSides(grid, i, MapKind.SURFACE) != 0;
    }

    // Whether a side isn't drawn because of what's in the block next to it, e.g. inside water
    private static boolean isJoined(BlockPalette palette, char block, char next, int side) {
        if (isOnlyFluid(palette.state(block))) {
            return palette.shareFluid(block, next);
        }
        return next == block && palette.joins(block, side);
    }

    // Which of a block's visible sides show the water that it's in, e.g. a waterlogged fence's. As
    // in the game, that's any that aren't against more water, or covered by the block itself.
    private static int waterSides(BlockGrid grid, int i, int visibleSides) {
        final var palette = grid.palette();
        final var block = grid.blocks()[i];
        final var state = palette.state(block);
        if (state.is(Blocks.WATER) || !state.getFluidState().is(Fluids.WATER)) {
            return 0;
        }

        var sides = 0;
        for (var side = 0; side < SIDES; side++) {
            if ((visibleSides >> side & 1) == 0) {
                continue;
            }
            final var next = grid.blocks()[i + BlockGrid.step(side)];
            if (!palette.shareFluid(block, next) && !palette.covers(block, side)) {
                sides |= 1 << side;
            }
        }
        return sides;
    }

    // Whether light can get into the block from a space that one of its visible sides faces. It
    // can't through a top slab's top, for example, so the light under that has to be left out, as
    // it could be a sealed room's.
    private static boolean isInsideVisible(BlockGrid grid, int i, int visibleSides) {
        final var palette = grid.palette();
        final var block = grid.blocks()[i];
        if (palette.state(block).isSolidRender()) {
            return false;
        }
        for (var side = 0; side < SIDES; side++) {
            if ((visibleSides >> side & 1) == 0) {
                continue;
            }
            final var next = grid.blocks()[i + BlockGrid.step(side)];
            if (!palette.stopsBetween(next, block, opposite(side))) {
                return true;
            }
        }
        return false;
    }

    // Whether a space can be seen into. On a surface map, that's if daylight reaches it, it can be
    // seen from the sky, or it's in an unexplored chunk, so the edge of the explored world is cut
    // open. Anything on a cave map can be, as long as it's in the grid, since sides against solid
    // blocks are covered.
    private static boolean isOpen(BlockGrid grid, int i, MapKind kind) {
        if (i < 0 || i >= grid.size()) {
            return false;
        }
        return switch (kind) {
            case SURFACE -> (grid.light()[i] & DAYLIGHT) != 0 || grid.seen()[i]
                || grid.blocks()[i] == BlockPalette.UNEXPLORED;
            case CAVE -> true;
        };
    }

    private static int opposite(int side) {
        return side ^ 1;
    }

    // Barriers, light blocks, and structure voids
    private static boolean isNeverDrawn(BlockState state) {
        return hasNoLook(state) && state.getFluidState().isEmpty();
    }

    // Water, lava, and bubble columns, along with waterlogged barriers and light blocks
    private static boolean isOnlyFluid(BlockState state) {
        return hasNoLook(state) && !state.getFluidState().isEmpty();
    }

    // Some blocks like end portals look invisible too, but the game draws those in other ways
    private static boolean hasNoLook(BlockState state) {
        return state.getRenderShape() == RenderShape.INVISIBLE && !state.hasBlockEntity();
    }

    private static VisibleBlock block(BlockGrid grid, int i, int x, int y, int z, int visibleSides) {
        final var state = grid.palette().state(grid.blocks()[i]);
        final var sides = isInsideVisible(grid, i, visibleSides) ? visibleSides | VisibleBlock.INSIDE : visibleSides;
        final var waterSides = waterSides(grid, i, visibleSides);
        final var fluidCorners = isOnlyFluid(state) || waterSides != 0 ? FluidCorners.of(grid, i) : 0;
        return new VisibleBlock(x, grid.minY() + y, z, withoutSecrets(state), sides, waterSides, fluidCorners);
    }

    // Some states say more than can be seen. A note block's instrument depends on the block under
    // it, and a jukebox says whether there's a record inside.
    private static BlockState withoutSecrets(BlockState state) {
        return state.trySetValue(BlockStateProperties.NOTEBLOCK_INSTRUMENT, NoteBlockInstrument.HARP)
            .trySetValue(BlockStateProperties.HAS_RECORD, false);
    }

    /**
     * Finds the light in each space that the chunk's visible blocks face. The spaces are in the
     * order of a {@link VisibleChunk}. Spaces that only darkness faces have none, as darkness is
     * drawn black whatever's on it, and light there could give away a hidden room's lamps.
     */
    static byte[] light(BlockGrid grid, ChunkPos pos, List<VisibleBlock> blocks) {
        final var spaces = spacesFaced(grid, blocks);
        final var others = blocks.stream().filter(block -> block.state() != VisibleBlock.DARKNESS).toList();
        final var facedByOthers = spacesFaced(grid, others);
        final var light = new byte[spaces.cardinality()];
        var count = 0;
        for (var i = spaces.nextSetBit(0); i >= 0; i = spaces.nextSetBit(i + 1)) {
            final var x = i % SPACES_WIDTH - 1;
            final var z = i / SPACES_WIDTH % SPACES_WIDTH - 1;
            final var y = i / (SPACES_WIDTH * SPACES_WIDTH);
            if (facedByOthers.get(i)) {
                final var index = BlockGrid.index(grid.startX(pos) + x, y, grid.startZ(pos) + z);
                // Unexplored chunks have no light of their own, so the edge of the explored world
                // is lit as if it's cut open
                final var isUnexplored = grid.blocks()[index] == BlockPalette.UNEXPLORED;
                light[count] = isUnexplored ? (byte) DAYLIGHT : grid.light()[index];
            }
            count++;
        }
        return light;
    }

    private static BitSet spacesFaced(BlockGrid grid, List<VisibleBlock> blocks) {
        final var steps = new int[]{
            -SPACES_WIDTH * SPACES_WIDTH, SPACES_WIDTH * SPACES_WIDTH, -SPACES_WIDTH, SPACES_WIDTH, -1, 1, 0
        };
        final var spaces = new BitSet();
        for (final var block : blocks) {
            final var y = block.y() - grid.minY();
            final var space = (y * SPACES_WIDTH + block.z() + 1) * SPACES_WIDTH + block.x() + 1;
            for (var side = 0; side < steps.length; side++) {
                if ((block.sides() >> side & 1) != 0) {
                    spaces.set(space + steps[side]);
                }
            }
        }
        return spaces;
    }
}
