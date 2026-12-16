package dev.seeruk.scry.connector.world;

/**
 * Which of a dimension's blocks are on a map.
 */
public enum MapKind {
    /** What daylight reaches or can be seen from the sky, so not caves or sealed rooms. */
    SURFACE,
    /** Everything that touches air or a fluid, however deep it is. */
    CAVE
}
