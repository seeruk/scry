package dev.seeruk.scry.connector.world;

import it.unimi.dsi.fastutil.ints.IntArrayList;
import net.minecraft.core.Direction;

import java.util.stream.Stream;

/**
 * Works out the light in a {@link BlockGrid}.
 */
final class Light {
    /** The brightest that light can be. */
    static final int MAX = 15;

    private static final int DAYLIGHT = 4;
    private static final int BLOCK_LIGHT = 0;
    private static final int DOWN = Direction.DOWN.ordinal();

    // The blocks to spread light from, by how bright they are
    private final IntArrayList[] spreading = Stream.generate(IntArrayList::new)
        .limit(MAX + 1)
        .toArray(IntArrayList[]::new);

    /**
     * Lights a grid, which must be dark.
     */
    void fill(BlockGrid grid) {
        shineDaylight(grid);
        spread(grid, DAYLIGHT, grid.palette().daylightLost());
        shineBlocks(grid);
        spread(grid, BLOCK_LIGHT, grid.palette().blockLightLost());
    }

    // Daylight goes straight down at full strength, until something stops it. That includes
    // through water, unlike in the game, so that deep sea floors aren't dark.
    private void shineDaylight(BlockGrid grid) {
        final var lowestLit = new int[BlockGrid.LAYER];
        for (var column = 0; column < BlockGrid.LAYER; column++) {
            var y = grid.height();
            while (y > 0 && shinesDownTo(grid, (y - 1) * BlockGrid.LAYER + column)) {
                y--;
                grid.light()[y * BlockGrid.LAYER + column] = (byte) (MAX << DAYLIGHT);
            }
            lowestLit[column] = y;
        }

        // Only blocks next to a darker column can spread daylight, which is far fewer of them
        for (var column = 0; column < BlockGrid.LAYER; column++) {
            final var darker = highestNextTo(lowestLit, column);
            for (var y = lowestLit[column]; y < darker; y++) {
                spreading[MAX].add(y * BlockGrid.LAYER + column);
            }
        }
    }

    // Whether daylight that's just above a block goes straight down into it
    private static boolean shinesDownTo(BlockGrid grid, int i) {
        final var block = grid.blocks()[i];
        if (grid.palette().stopsDaylight(block)) {
            return false;
        }
        final var above = i + BlockGrid.LAYER;
        return above >= grid.size() || !grid.palette().stopsBetween(grid.blocks()[above], block, DOWN);
    }

    private static int highestNextTo(int[] heights, int column) {
        final var x = column % BlockGrid.WIDTH;
        final var z = column / BlockGrid.WIDTH;
        var highest = 0;
        if (x > 0) {
            highest = Math.max(highest, heights[column - 1]);
        }
        if (x < BlockGrid.WIDTH - 1) {
            highest = Math.max(highest, heights[column + 1]);
        }
        if (z > 0) {
            highest = Math.max(highest, heights[column - BlockGrid.WIDTH]);
        }
        if (z < BlockGrid.WIDTH - 1) {
            highest = Math.max(highest, heights[column + BlockGrid.WIDTH]);
        }
        return highest;
    }

    private void shineBlocks(BlockGrid grid) {
        grid.lights().forEach(i -> {
            final var given = grid.palette().lightGiven(grid.blocks()[i]);
            grid.light()[i] |= (byte) given;
            spreading[given].add(i);
        });
    }

    // Goes from the brightest to the darkest, so each block is only spread from once. The `kind` is
    // how far its 4 bits are shifted.
    private void spread(BlockGrid grid, int kind, byte[] lost) {
        final var blocks = grid.blocks();
        final var light = grid.light();
        for (var level = MAX; level > 0; level--) {
            final var from = spreading[level];
            for (var next = 0; next < from.size(); next++) {
                final var i = from.getInt(next);
                if ((light[i] >> kind & MAX) != level) {
                    // Something brighter got to it first
                    continue;
                }
                for (var side = 0; side < 6; side++) {
                    if (isEdge(grid, i, side)) {
                        continue;
                    }
                    final var to = i + BlockGrid.step(side);
                    final var left = level - lost[blocks[to]];
                    if (left > (light[to] >> kind & MAX) && !grid.palette().stopsBetween(blocks[i], blocks[to], side)) {
                        light[to] = (byte) (light[to] & ~(MAX << kind) | left << kind);
                        spreading[left].add(to);
                    }
                }
            }
            from.clear();
        }
    }

    private static boolean isEdge(BlockGrid grid, int i, int side) {
        return switch (side) {
            case 0 -> i < BlockGrid.LAYER;
            case 1 -> i >= grid.size() - BlockGrid.LAYER;
            case 2 -> i / BlockGrid.WIDTH % BlockGrid.WIDTH == 0;
            case 3 -> i / BlockGrid.WIDTH % BlockGrid.WIDTH == BlockGrid.WIDTH - 1;
            case 4 -> i % BlockGrid.WIDTH == 0;
            case 5 -> i % BlockGrid.WIDTH == BlockGrid.WIDTH - 1;
            default -> throw new IllegalArgumentException("No side " + side);
        };
    }
}
