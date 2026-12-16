package dev.seeruk.scry.connector.world;

import it.unimi.dsi.fastutil.longs.Long2BooleanOpenHashMap;
import it.unimi.dsi.fastutil.objects.Reference2IntOpenHashMap;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.lighting.LightEngine;
import net.minecraft.world.phys.shapes.Shapes;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Predicate;

/**
 * Numbers the blocks in a {@link BlockGrid}, and keeps what's needed to light them, and to work out
 * which are visible.
 */
final class BlockPalette {
    /** The number for every kind of air. */
    static final char AIR = 0;
    /** The number for blocks in chunks that haven't been explored. */
    static final char UNEXPLORED = 1;

    private static final int MAX_SIZE = Character.MAX_VALUE + 1;
    private static final byte ALL_LIGHT = 15;
    private static final Direction[] SIDES = Direction.values();

    private final Reference2IntOpenHashMap<BlockState> numbers = new Reference2IntOpenHashMap<>();
    private final List<BlockState> states = new ArrayList<>();
    // Whether the shapes of each pair of blocks stop light, which is slow to work out
    private final Long2BooleanOpenHashMap stopsBetween = new Long2BooleanOpenHashMap();
    private byte[] daylightLost = new byte[256];
    private byte[] blockLightLost = new byte[256];
    private byte[] lightGiven = new byte[256];
    private byte[] joinedSides = new byte[256];
    private byte[] coveringSides = new byte[256];
    private boolean[] hasShape = new boolean[256];

    BlockPalette() {
        numbers.defaultReturnValue(-1);
        clear();
    }

    /**
     * Forgets every block, other than {@link #AIR} and {@link #UNEXPLORED}.
     */
    void clear() {
        numbers.clear();
        states.clear();
        stopsBetween.clear();
        add(Blocks.AIR.defaultBlockState());
        // `UNEXPLORED` acts as bedrock, so no light gets through it, but it doesn't cover the sides
        // that face it, so the edge of the explored world can be seen
        add(Blocks.BEDROCK.defaultBlockState());
        coveringSides[UNEXPLORED] = 0;
        numbers.clear();
    }

    /**
     * Adds a block, unless it's already there, and gives its number.
     */
    char addIfNew(BlockState state) {
        if (state.isAir()) {
            return AIR;
        }
        final var number = numbers.getInt(state);
        if (number != -1) {
            return (char) number;
        }
        return add(state);
    }

    private char add(BlockState state) {
        final var number = states.size();
        if (number == MAX_SIZE) {
            throw new IllegalStateException("Too many kinds of block in one place");
        }
        if (number == lightGiven.length) {
            daylightLost = Arrays.copyOf(daylightLost, number * 2);
            blockLightLost = Arrays.copyOf(blockLightLost, number * 2);
            lightGiven = Arrays.copyOf(lightGiven, number * 2);
            joinedSides = Arrays.copyOf(joinedSides, number * 2);
            coveringSides = Arrays.copyOf(coveringSides, number * 2);
            hasShape = Arrays.copyOf(hasShape, number * 2);
        }

        numbers.put(state, number);
        states.add(state);
        daylightLost[number] = stopsDaylight(state) ? ALL_LIGHT : 1;
        blockLightLost[number] = (byte) Math.max(1, state.getLightDampening());
        lightGiven[number] = (byte) state.getLightEmission();
        joinedSides[number] = sides(side -> state.skipRendering(state, side));
        coveringSides[number] = sides(side -> covers(state, side));
        hasShape[number] = state.canOcclude() && state.useShapeForLightOcclusion();
        return (char) number;
    }

    BlockState state(char number) {
        return states.get(number);
    }

    /**
     * How much daylight is lost as it spreads into each block, by number.
     */
    byte[] daylightLost() {
        return daylightLost;
    }

    /**
     * How much light from other blocks is lost as it spreads into each block, by number.
     */
    byte[] blockLightLost() {
        return blockLightLost;
    }

    boolean stopsDaylight(char number) {
        return daylightLost[number] == ALL_LIGHT;
    }

    /**
     * Whether the shapes of two blocks stop light from going between them, as in the game. For
     * example, light can't go down through the bottom of a slab.
     *
     * @param from The block that the light is coming from.
     * @param to The block next to it.
     * @param side Which side of {@code from} is next to {@code to}, in {@link Direction}'s order.
     */
    boolean stopsBetween(char from, char to, int side) {
        if (!hasShape[from] && !hasShape[to]) {
            return false;
        }
        final var key = (long) from << 32 | (long) to << 16 | side;
        return stopsBetween.computeIfAbsent(key, _ -> shapesMeet(from, to, SIDES[side]));
    }

    // Whether their shapes cover the whole of the face between them
    private boolean shapesMeet(char from, char to, Direction side) {
        return Shapes.faceShapeOccludes(
            LightEngine.getOcclusionShape(state(from), side),
            LightEngine.getOcclusionShape(state(to), side.getOpposite())
        );
    }

    /**
     * How much light a block gives off, from 0 to 15.
     */
    int lightGiven(char number) {
        return lightGiven[number];
    }

    /**
     * Whether a side isn't drawn when it's next to the same state, e.g. on glass.
     */
    boolean joins(char number, int side) {
        return (joinedSides[number] >> side & 1) != 0;
    }

    /**
     * Whether two blocks have the same fluid in them, e.g. water and seagrass.
     */
    boolean shareFluid(char a, char b) {
        final var fluid = state(a).getFluidState();
        return !fluid.isEmpty() && state(b).getFluidState().is(fluid.getType());
    }

    /**
     * Whether a side of a block completely covers the side against it. Some let light through
     * anyway, e.g. the bottom of a carpet.
     */
    boolean covers(char number, int side) {
        return (coveringSides[number] >> side & 1) != 0;
    }

    // Lava lets light through in the game, but can't be seen through
    private static boolean stopsDaylight(BlockState state) {
        return state.isSolidRender() || state.getLightDampening() >= ALL_LIGHT || state.is(Blocks.LAVA);
    }

    private static boolean covers(BlockState state, Direction side) {
        return state.canOcclude() && Block.isFaceFull(state.getFaceOcclusionShape(side), side);
    }

    private static byte sides(Predicate<Direction> included) {
        var sides = 0;
        for (final var side : SIDES) {
            if (included.test(side)) {
                sides |= 1 << side.ordinal();
            }
        }
        return (byte) sides;
    }
}
