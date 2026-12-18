package dev.seeruk.scry.connector.world;

/**
 * What tiles are worked out in, by {@link TileReader}s. It's big, so one is meant to be shared by
 * every reader that's used on the same thread.
 */
public final class Workspace {
    final BlockGrid grid = new BlockGrid();
    final Light light = new Light();
    final Sight sight = new Sight();
}
