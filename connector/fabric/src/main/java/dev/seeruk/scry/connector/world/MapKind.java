package dev.seeruk.scry.connector.world;

/**
 * Which of a dimension's blocks are on a map.
 */
public enum MapKind {
    /** What daylight reaches, so caves and sealed rooms are left out. */
    SURFACE,
    /** Everything that touches air or a fluid, however deep it is. */
    CAVE
}
