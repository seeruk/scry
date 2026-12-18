package dev.seeruk.scry.connector.sending;

import dev.seeruk.scry.connector.service.ChunkMessage;
import dev.seeruk.scry.connector.service.Retries;
import dev.seeruk.scry.connector.service.ServiceClient;
import dev.seeruk.scry.connector.world.Tile;
import dev.seeruk.scry.connector.world.VisibleChunk;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

/**
 * Sends every explored chunk of a map to the service, carrying on from where it got to before. It
 * goes a tile at a time, starting around the dimension's spawn, with changes sent between them.
 */
final class Import {
    private static final Logger LOGGER = LoggerFactory.getLogger(Import.class);
    private static final Duration BETWEEN_REPORTS = Duration.ofMinutes(1);

    private final SentMap map;
    private final ServiceClient service;
    private final Pace pace;
    private final Path progressFile;
    private final ChangeSender changes;

    private int chunksSent;
    private Instant lastReport = Instant.now();

    /**
     * @param map The map to import.
     * @param service Where to send the chunks.
     * @param pace How fast to go.
     * @param progressFile Where to keep how far the import has got.
     * @param changes What sends changes between tiles.
     */
    Import(SentMap map, ServiceClient service, Pace pace, Path progressFile, ChangeSender changes) {
        this.map = map;
        this.service = service;
        this.pace = pace;
        this.progressFile = progressFile;
        this.changes = changes;
    }

    /**
     * Forgets what's already been imported, then imports all of it.
     */
    void startAgain() {
        try {
            ImportProgress.NONE.write(progressFile);
        } catch (IOException e) {
            LOGGER.error("Couldn't start importing {} again", map.id(), e);
            return;
        }
        carryOn();
    }

    /**
     * Imports what's left, stopping early if the thread is interrupted, which it stays. Does nothing
     * if it's already finished.
     */
    void carryOn() {
        try {
            final var progress = ImportProgress.read(progressFile);
            if (!progress.finished()) {
                importRegions(progress);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            LOGGER.info("Stopped importing {}, and will carry on next time", map.id());
        } catch (IOException | RuntimeException | Error e) {
            LOGGER.error("Couldn't import {}. It'll try again when the server next starts", map.id(), e);
        }
    }

    private void importRegions(ImportProgress before) throws IOException, InterruptedException {
        final var regions = Region.in(Region.folder(map.level()), map.level().getRespawnData().pos());
        final var left = regions.size() - before.regions().size();
        LOGGER.info("Importing {}, with {} of its {} regions left", map.id(), left, regions.size());

        var progress = before;
        for (final var region : regions) {
            if (progress.regions().contains(region)) {
                continue;
            }
            for (final var tile : Tile.inRegion(region.x(), region.z()).toList()) {
                importTile(tile);
                reportIfDue(progress, regions.size());
            }
            progress = progress.with(region);
            progress.write(progressFile);
        }

        ImportProgress.FINISHED.write(progressFile);
        LOGGER.info("Finished importing {}, after sending {} chunks", map.id(), chunksSent);
    }

    private void importTile(Tile tile) throws InterruptedException {
        final var start = System.nanoTime();
        final var chunks = read(tile);
        if (chunks.isEmpty()) {
            return;
        }

        final var message = ChunkMessage.write(chunks, map.level().getMinY());
        Retries.sendUntilAccepted(map.id(), () -> service.sendChunks(map.id(), message));
        map.recordSent(chunks);
        chunksSent += chunks.size();
        final var took = Duration.ofNanos(System.nanoTime() - start);
        changes.sendDuring(pace.pauseAfter(chunks.size(), took, Pace.tickLoad(map.level().getServer())));
    }

    // Leaves out a tile that can't be read, as the import would never get past it otherwise
    private List<VisibleChunk> read(Tile tile) throws InterruptedException {
        try {
            return map.reader().read(tile);
        } catch (RuntimeException e) {
            LOGGER.warn("Couldn't read {} of {}, so it's left off the map", tile, map.id(), e);
            return List.of();
        }
    }

    private void reportIfDue(ImportProgress progress, int regionCount) {
        if (Duration.between(lastReport, Instant.now()).compareTo(BETWEEN_REPORTS) < 0) {
            return;
        }
        lastReport = Instant.now();
        final var done = progress.regions().size();
        LOGGER.info("Importing {}: {} of {} regions done, and {} chunks sent", map.id(), done, regionCount, chunksSent);
    }
}
