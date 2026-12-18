package dev.seeruk.scry.connector.world;

/**
 * A named banner that can be seen on a map.
 *
 * @param block The index of the banner's block in its chunk's visible blocks.
 * @param colour The name of the banner's base colour, e.g. {@code light_blue}.
 * @param name The banner's name, as plain text.
 */
public record VisibleBanner(int block, String colour, String name) {}
