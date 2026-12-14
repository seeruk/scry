package dev.seeruk.scry.exporter.game;

import net.minecraft.util.RandomSource;
import net.minecraft.world.level.levelgen.PositionalRandomFactory;

/**
 * Stands in for the game's random numbers where it picks between a block's models, so that each
 * outcome can be tried in turn.
 */
final class Roll implements RandomSource {
    private final int roll;
    private final int rolls;
    private int mostScaled = 1;
    private int remainders = 1;

    /**
     * @param roll Which roll this is, from 0.
     * @param rolls How many rolls there'll be.
     */
    Roll(int roll, int rolls) {
        this.roll = roll;
        this.rolls = rolls;
    }

    /**
     * How many rolls it takes to see every outcome, from what's been picked between so far.
     */
    int outcomes() {
        return Math.multiplyExact(mostScaled, remainders);
    }

    // Every choice is made from the same random number. The game scales it down if the choice is
    // between a power of two, and uses its remainder if not. That matters for which parts of a
    // model are seen together, e.g. fire's.
    @Override
    public int nextInt(int bound) {
        if (Integer.bitCount(bound) == 1) {
            mostScaled = Math.max(mostScaled, bound);
            return (int) ((long) roll * bound / rolls);
        }
        remainders = Math.multiplyExact(remainders / greatestCommonDivisor(remainders, bound), bound);
        return roll % bound;
    }

    private static int greatestCommonDivisor(int a, int b) {
        return b == 0 ? a : greatestCommonDivisor(b, a % b);
    }

    // Models in several parts use one seed for every part, so they're all given the same roll

    @Override
    public long nextLong() {
        return 0;
    }

    @Override
    public void setSeed(long seed) {}

    @Override
    public RandomSource fork() {
        throw unexpected();
    }

    @Override
    public PositionalRandomFactory forkPositional() {
        throw unexpected();
    }

    @Override
    public int nextInt() {
        throw unexpected();
    }

    @Override
    public boolean nextBoolean() {
        throw unexpected();
    }

    @Override
    public float nextFloat() {
        throw unexpected();
    }

    @Override
    public double nextDouble() {
        throw unexpected();
    }

    @Override
    public double nextGaussian() {
        throw unexpected();
    }

    private static UnsupportedOperationException unexpected() {
        return new UnsupportedOperationException("The game only picks between models with nextInt(bound)");
    }
}
