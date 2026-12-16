package dev.seeruk.scry.connector.world;

import net.minecraft.core.Direction;

import java.util.Arrays;

/**
 * Works out which spaces in a {@link BlockGrid} could be seen from the sky, from any of the angles
 * that maps are looked at from: down at 30°, turned to any side, or straight down. It allows every
 * path that a line of sight could take through what light can go through, and some that it
 * couldn't, so it can say that more can be seen than really can, but never less.
 */
final class Sight {
    // How far paths can go across is in 16ths of a space
    private static final int WHOLE = 16;
    // A line down at 30° goes across √3 spaces for each space it goes down, along each axis at
    // most. It's rounded up, so paths can go a little further than lines would.
    private static final int ACROSS = (int) Math.ceil(WHOLE / Math.tan(Math.toRadians(30)));
    // The most that a path can have saved up to go across. A line can start anywhere in a space, so
    // it can cross into one more than it's gone across.
    private static final int MOST = ACROSS + WHOLE;
    private static final byte UNREACHED = -1;

    // Each quarter turn that lines can go in, as the way they go across along X and Z
    private static final int[][] QUARTERS = {{1, 1}, {1, -1}, {-1, 1}, {-1, -1}};

    private static final int UP = Direction.UP.ordinal();
    private static final int NORTH = Direction.NORTH.ordinal();
    private static final int SOUTH = Direction.SOUTH.ordinal();
    private static final int WEST = Direction.WEST.ordinal();
    private static final int EAST = Direction.EAST.ordinal();

    // How far a path that reaches each space can still go across along X and Z, or `UNREACHED`
    private byte[] acrossX = new byte[0];
    private byte[] acrossZ = new byte[0];

    /**
     * Marks the spaces in a grid that can be seen, in its {@code seen}.
     *
     * @param grid The grid, which must be filled.
     */
    void fill(BlockGrid grid) {
        if (grid.size() > acrossX.length) {
            acrossX = new byte[grid.size()];
            acrossZ = new byte[grid.size()];
        }
        final var seen = grid.seen();
        Arrays.fill(seen, 0, grid.size(), false);
        for (final var quarter : QUARTERS) {
            follow(grid, quarter[0], quarter[1]);
            for (var i = 0; i < grid.size(); i++) {
                seen[i] |= acrossX[i] != UNREACHED;
            }
        }
    }

    // Follows paths down from the sky that go `stepX` and `stepZ` across, a layer at a time from
    // the top. In each layer, the spaces that paths come from go first.
    private void follow(BlockGrid grid, int stepX, int stepZ) {
        for (var y = grid.height() - 1; y >= 0; y--) {
            for (var stepsZ = 0; stepsZ < BlockGrid.WIDTH; stepsZ++) {
                final var z = stepZ > 0 ? stepsZ : BlockGrid.WIDTH - 1 - stepsZ;
                for (var stepsX = 0; stepsX < BlockGrid.WIDTH; stepsX++) {
                    final var x = stepX > 0 ? stepsX : BlockGrid.WIDTH - 1 - stepsX;
                    reach(grid, x, y, z, stepX, stepZ);
                }
            }
        }
    }

    // Works out how far paths that reach a space can still go across, from the space above it, and
    // the ones before it along X and Z. Going down saves up more to go across, and going across a
    // space uses it up. Each axis keeps the most that any path has, so a space is reached if any
    // path could reach it. Paths from past the grid's sides aren't followed, so a sealed cavern
    // that carries on past the chunks around the tile isn't seen.
    private void reach(BlockGrid grid, int x, int y, int z, int stepX, int stepZ) {
        final var i = BlockGrid.index(x, y, z);
        acrossX[i] = UNREACHED;
        acrossZ[i] = UNREACHED;
        if (grid.palette().stopsDaylight(grid.blocks()[i])) {
            return;
        }

        final var above = i + BlockGrid.LAYER;
        // The grid's top layer is all air, so the sky's above it
        if (y == grid.height() - 1) {
            keepMost(i, MOST, MOST);
        } else if (acrossX[above] != UNREACHED && canGo(grid, i, UP)) {
            keepMost(i, Math.min(acrossX[above] + ACROSS, MOST), Math.min(acrossZ[above] + ACROSS, MOST));
        }
        final var fromX = i - stepX;
        if (isInGrid(x - stepX, z) && acrossX[fromX] >= WHOLE && canGo(grid, i, stepX > 0 ? WEST : EAST)) {
            keepMost(i, acrossX[fromX] - WHOLE, acrossZ[fromX]);
        }
        final var fromZ = i - stepZ * BlockGrid.WIDTH;
        if (isInGrid(x, z - stepZ) && acrossZ[fromZ] >= WHOLE && canGo(grid, i, stepZ > 0 ? NORTH : SOUTH)) {
            keepMost(i, acrossX[fromZ], acrossZ[fromZ] - WHOLE);
        }
    }

    private void keepMost(int i, int x, int z) {
        acrossX[i] = (byte) Math.max(acrossX[i], x);
        acrossZ[i] = (byte) Math.max(acrossZ[i], z);
    }

    private static boolean isInGrid(int x, int z) {
        return x >= 0 && x < BlockGrid.WIDTH && z >= 0 && z < BlockGrid.WIDTH;
    }

    // Whether light can go between a space and the one on one side of it
    private static boolean canGo(BlockGrid grid, int from, int side) {
        final var blocks = grid.blocks();
        final var palette = grid.palette();
        final var to = from + BlockGrid.step(side);
        return !palette.stopsDaylight(blocks[to]) && !palette.stopsBetween(blocks[from], blocks[to], side);
    }
}
