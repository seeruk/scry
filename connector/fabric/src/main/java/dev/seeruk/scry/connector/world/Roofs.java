package dev.seeruk.scry.connector.world;

import it.unimi.dsi.fastutil.ints.IntArrayList;
import it.unimi.dsi.fastutil.ints.IntPredicate;

import java.util.Arrays;

/**
 * Takes the roof off the highest caves under a height in {@link BlockGrid}s, e.g. the Nether's
 * roof, so that they can be seen from above. Each column of blocks is cut at its own height.
 */
final class Roofs {
    // How many blocks of air on top of each other there must be under the roof. Smaller pockets in
    // it are left in.
    private static final int GAP = 4;
    // How far a column with no gap looks for ones with a gap. The columns just outside a tile must
    // be cut the same in every tile that reads them, so what they're cut by must be in the grid,
    // which has a chunk around the tile.
    private static final int REACH = 15;
    // Cuts for columns with no gap, which haven't been cut yet, and for unexplored ones
    private static final int NO_GAP = -1;
    private static final int UNEXPLORED = -2;

    private Roofs() {
    }

    /**
     * Leaves out the roof above each column's highest gap of air, cutting it at the top of the
     * gap. Columns with no gap are cut as high as the highest of the nearest columns that have one,
     * if any are in reach, or keep the roof if not. Unexplored columns aren't changed.
     *
     * @param grid The blocks to take the roof off, which must not have been lit yet.
     * @param topY The highest Y to look for gaps from. Everything above it must already be air.
     */
    static void remove(BlockGrid grid, int topY) {
        final var top = Math.min(topY - grid.minY(), grid.height() - 1);
        final var cuts = gapTops(grid.blocks(), top);
        cutColumnsWithNoGap(cuts, top);
        leaveOutAbove(grid, cuts, top);
    }

    // The layer at the top of each column's highest gap, by column
    private static int[] gapTops(char[] blocks, int top) {
        final var tops = new int[BlockGrid.LAYER];
        for (var column = 0; column < BlockGrid.LAYER; column++) {
            tops[column] = gapTop(blocks, column, top);
        }
        return tops;
    }

    private static int gapTop(char[] blocks, int column, int top) {
        if (blocks[top * BlockGrid.LAYER + column] == BlockPalette.UNEXPLORED) {
            return UNEXPLORED;
        }

        var air = 0;
        for (var y = top; y >= 0; y--) {
            air = blocks[y * BlockGrid.LAYER + column] == BlockPalette.AIR ? air + 1 : 0;
            if (air == GAP) {
                return y + GAP - 1;
            }
        }
        return NO_GAP;
    }

    // Goes out from the columns with a gap a block at a time, so each column with no gap is cut by
    // the nearest, with only what's in reach of it
    private static void cutColumnsWithNoGap(int[] cuts, int top) {
        final var nearest = new int[BlockGrid.LAYER];
        Arrays.fill(nearest, NO_GAP);
        var edge = new IntArrayList();
        for (var column = 0; column < BlockGrid.LAYER; column++) {
            if (cuts[column] >= 0) {
                edge.add(column);
            }
        }

        for (var distance = 1; distance <= REACH && !edge.isEmpty(); distance++) {
            final var reached = new IntArrayList();
            for (final var column : edge) {
                reachAround(column, cuts, nearest, reached);
            }
            for (final var column : reached) {
                cuts[column] = nearest[column];
            }
            edge = reached;
        }

        for (var column = 0; column < BlockGrid.LAYER; column++) {
            if (cuts[column] == NO_GAP) {
                cuts[column] = top;
            }
        }
    }

    // Passes a column's cut on to the columns around it that have no gap, keeping the highest
    private static void reachAround(int column, int[] cuts, int[] nearest, IntArrayList reached) {
        final var x = column % BlockGrid.WIDTH;
        final var z = column / BlockGrid.WIDTH;
        for (var aroundZ = z - 1; aroundZ <= z + 1; aroundZ++) {
            for (var aroundX = x - 1; aroundX <= x + 1; aroundX++) {
                final var around = aroundZ * BlockGrid.WIDTH + aroundX;
                if (!isInGrid(aroundX, aroundZ) || cuts[around] != NO_GAP) {
                    continue;
                }
                if (nearest[around] == NO_GAP) {
                    reached.add(around);
                }
                nearest[around] = Math.max(nearest[around], cuts[column]);
            }
        }
    }

    private static boolean isInGrid(int x, int z) {
        return x >= 0 && x < BlockGrid.WIDTH && z >= 0 && z < BlockGrid.WIDTH;
    }

    private static void leaveOutAbove(BlockGrid grid, int[] cuts, int top) {
        final var blocks = grid.blocks();
        for (var column = 0; column < BlockGrid.LAYER; column++) {
            if (cuts[column] == UNEXPLORED) {
                continue;
            }
            for (var y = cuts[column] + 1; y <= top; y++) {
                blocks[y * BlockGrid.LAYER + column] = BlockPalette.AIR;
            }
        }
        grid.lights().removeIf((IntPredicate) i -> blocks[i] == BlockPalette.AIR);
    }
}
