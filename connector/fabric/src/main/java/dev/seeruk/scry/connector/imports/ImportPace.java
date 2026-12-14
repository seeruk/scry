package dev.seeruk.scry.connector.imports;

import java.time.Duration;

/**
 * How fast an import may go.
 *
 * @param chunksPerSecond The most chunks to import in a second.
 */
record ImportPace(int chunksPerSecond) {
    // How much of each tick's time the server can use before the import slows down, and how slow
    // it gets by the time there's none left
    private static final double BUSY = 0.6;
    private static final double SLOWEST = 0.05;

    /**
     * How long to wait after importing some chunks, before importing any more.
     *
     * @param chunks How many chunks were imported.
     * @param took How long they took.
     * @param tickLoad How much of each tick's time the server is using, where 1 is all of it.
     */
    Duration pauseAfter(int chunks, Duration took, double tickLoad) {
        final var seconds = chunks / (chunksPerSecond * share(tickLoad));
        final var pause = Duration.ofNanos((long) (seconds * 1e9)).minus(took);
        return pause.isNegative() ? Duration.ZERO : pause;
    }

    // How much of the limit can be used
    private static double share(double tickLoad) {
        final var room = (1 - tickLoad) / (1 - BUSY);
        return Math.clamp(room, SLOWEST, 1);
    }
}
