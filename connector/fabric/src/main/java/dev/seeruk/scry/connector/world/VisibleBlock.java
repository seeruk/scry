package dev.seeruk.scry.connector.world;

import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;

/**
 * A block that can be seen on a map.
 *
 * @param x The block's X in its chunk, from 0 to 15.
 * @param y The block's Y in the world.
 * @param z The block's Z in its chunk, from 0 to 15.
 * @param state The block's state, with the defaults for any properties that say what's hidden.
 * @param sides The sides that can be seen, as a bit for each, in the order of {@link Direction}.
 *     There's also {@link #INSIDE}, if the block can be seen into or around.
 * @param waterSides Which of those sides show water that the block is in, e.g. a waterlogged
 *     fence's. Water itself has none, as its {@code sides} already say so.
 * @param fluidCorners How high the corners of its fluid's top are, if it has a fluid that can be
 *     seen, or 0 if not. It has a byte for each, in 255ths of a block, with the north-west in the
 *     lowest, then the north-east, south-west, and south-east.
 */
public record VisibleBlock(int x, int y, int z, BlockState state, int sides, int waterSides, int fluidCorners) {
    /** The bit for the inside of a block. */
    public static final int INSIDE = 1 << 6;

    /**
     * The state of darkness, which is a hidden space that faces one that can be seen into, e.g.
     * past where a cave stops being seen, or behind tinted glass, so it's drawn black. It's the air
     * outside of the world, which is never visible.
     */
    public static final BlockState DARKNESS = Blocks.VOID_AIR.defaultBlockState();
}
