package dev.seeruk.scry.api;

/**
 * Blocks in a rectangle, from its north-western block to its south-eastern one, both of which are
 * in it. Each block is the whole column at its x and z.
 *
 * @param west The x of its westernmost blocks.
 * @param north The z of its northernmost blocks.
 * @param east The x of its easternmost blocks, which can't be west of {@code west}.
 * @param south The z of its southernmost blocks, which can't be north of {@code north}.
 */
public record Rectangle(int west, int north, int east, int south) {
    /**
     * Makes a rectangle, failing if it's back to front, i.e. its east is west of its west, or its
     * south is north of its north.
     */
    public Rectangle {
        if (east < west || south < north) {
            throw new IllegalArgumentException(
                "A rectangle's east can't be west of its west, and its south can't be north of its north,"
                    + " but it's [" + west + ", " + north + ", " + east + ", " + south + "]"
            );
        }
    }

    /**
     * Returns the rectangle of a chunk's blocks, e.g. {@code [0, 0, 15, 15]} for the chunk at 0, 0.
     *
     * @param x The chunk's x, in chunks.
     * @param z The chunk's z, in chunks.
     * @return The chunk's rectangle.
     */
    public static Rectangle chunk(int x, int z) {
        return new Rectangle(x * 16, z * 16, x * 16 + 15, z * 16 + 15);
    }

    /**
     * Returns the rectangle with two blocks at its opposite corners, in either order.
     *
     * @param x1 The first block's x.
     * @param z1 The first block's z.
     * @param x2 The second block's x.
     * @param z2 The second block's z.
     * @return The rectangle between them.
     */
    public static Rectangle between(int x1, int z1, int x2, int z2) {
        return new Rectangle(Math.min(x1, x2), Math.min(z1, z2), Math.max(x1, x2), Math.max(z1, z2));
    }
}
