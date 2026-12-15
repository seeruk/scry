package dev.seeruk.scry.connector.world;

import net.minecraft.world.level.material.Fluid;

/**
 * Works out how high the corners of a fluid's top are, as the game does, so its top slopes between
 * the fluid around it, and the sides of two blocks of it meet.
 */
final class FluidCorners {
    /** How many steps a corner's height is in, from the bottom of its block to the top. */
    static final int STEPS = 255;

    // A height for a block that the fluid can't be in, which counts for nothing
    private static final float SOLID = -1;
    // Heights at least this high count for more, so the fluid stays close to full next to them
    private static final float HIGH = 0.8F;
    private static final float HIGH_WEIGHT = 10;

    private FluidCorners() {}

    /**
     * Works out the corners of a block's fluid, which it must have.
     *
     * @param grid The grid the block is in.
     * @param i Where the block is in the grid.
     * @return A byte for each corner's height in {@link #STEPS}, with the north-west in the lowest,
     *     then the north-east, south-west, and south-east.
     */
    static int of(BlockGrid grid, int i) {
        final var fluid = grid.palette().state(grid.blocks()[i]).getFluidState().getType();
        final var own = height(grid, fluid, i);
        if (own >= 1) {
            return packed(1, 1, 1, 1);
        }

        final var north = height(grid, fluid, i - BlockGrid.WIDTH);
        final var south = height(grid, fluid, i + BlockGrid.WIDTH);
        final var west = height(grid, fluid, i - 1);
        final var east = height(grid, fluid, i + 1);
        return packed(
            corner(grid, fluid, own, north, west, i - BlockGrid.WIDTH - 1),
            corner(grid, fluid, own, north, east, i - BlockGrid.WIDTH + 1),
            corner(grid, fluid, own, south, west, i + BlockGrid.WIDTH - 1),
            corner(grid, fluid, own, south, east, i + BlockGrid.WIDTH + 1)
        );
    }

    // How high the fluid is in a block: all the way up if there's more of it above, or 0 or SOLID if
    // the block doesn't have it, depending on whether it could flow into the block. The game still
    // uses `isSolid` for this, though it's deprecated.
    @SuppressWarnings("deprecation")
    private static float height(BlockGrid grid, Fluid fluid, int i) {
        final var state = grid.palette().state(grid.blocks()[i]);
        if (!state.getFluidState().is(fluid)) {
            return state.isSolid() ? SOLID : 0;
        }
        final var above = grid.palette().state(grid.blocks()[i + BlockGrid.LAYER]);
        return above.getFluidState().is(fluid) ? 1 : state.getFluidState().getOwnHeight();
    }

    // Mixes the heights of the blocks that share a corner. The diagonal one only counts if the fluid
    // could reach it from one of the others.
    private static float corner(BlockGrid grid, Fluid fluid, float own, float side, float otherSide, int diagonal) {
        if (side >= 1 || otherSide >= 1) {
            return 1;
        }

        final var mix = new float[2];
        if (side > 0 || otherSide > 0) {
            final var across = height(grid, fluid, diagonal);
            if (across >= 1) {
                return 1;
            }
            add(mix, across);
        }
        add(mix, own);
        add(mix, side);
        add(mix, otherSide);
        return mix[0] / mix[1];
    }

    // Adds a height to a weighted mean, as a total and a weight
    private static void add(float[] mix, float height) {
        if (height >= HIGH) {
            mix[0] += height * HIGH_WEIGHT;
            mix[1] += HIGH_WEIGHT;
        } else if (height >= 0) {
            mix[0] += height;
            mix[1] += 1;
        }
    }

    private static int packed(float northWest, float northEast, float southWest, float southEast) {
        return step(northWest) | step(northEast) << 8 | step(southWest) << 16 | step(southEast) << 24;
    }

    private static int step(float height) {
        return Math.round(height * STEPS);
    }
}
