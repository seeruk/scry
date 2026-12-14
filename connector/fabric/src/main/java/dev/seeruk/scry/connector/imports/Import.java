package dev.seeruk.scry.connector.imports;

import dev.seeruk.scry.connector.service.ChunkMessage;
import dev.seeruk.scry.connector.service.ServiceClient;
import dev.seeruk.scry.connector.world.Tile;
import dev.seeruk.scry.connector.world.TileReader;
import dev.seeruk.scry.connector.world.VisibleChunk;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.dimension.DimensionType;
import net.minecraft.world.level.storage.LevelResource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

/**
 * Sends every explored chunk of a world to the service, carrying on from where it got to before. It
 * goes a tile at a time, starting around the world's spawn.
 */
final class Import {
    private static final Logger LOGGER = LoggerFactory.getLogger(Import.class);
    private static final Duration FIRST_RETRY = Duration.ofSeconds(1);
    private static final Duration LONGEST_RETRY = Duration.ofMinutes(1);
    private static final Duration BETWEEN_REPORTS = Duration.ofMinutes(1);

    private final ServerLevel level;
    private final String map;
    private final ServiceClient service;
    private final ImportPace pace;
    private final Path progressFile;
    private final TileReader reader;

    private int chunksSent;
    private Instant lastReport = Instant.now();

    /**
     * @param level The world to import.
     * @param map The ID of the map that it's for.
     * @param service Where to send the chunks.
     * @param pace How fast to go.
     * @param progressFile Where to keep how far the import has got.
     */
    Import(ServerLevel level, String map, ServiceClient service, ImportPace pace, Path progressFile) {
        this.level = level;
        this.map = map;
        this.service = service;
        this.pace = pace;
        this.progressFile = progressFile;
        this.reader = new TileReader(level);
    }

    /**
     * Forgets what's already been imported, then imports all of it.
     */
    void startAgain() {
        try {
            ImportProgress.NONE.write(progressFile);
        } catch (IOException e) {
            LOGGER.error("Couldn't start importing {} again", map, e);
            return;
        }
        carryOn();
    }

    /**
     * Imports what's left, stopping early if the thread is interrupted. Does nothing if it's
     * already finished.
     */
    void carryOn() {
        try {
            final var progress = ImportProgress.read(progressFile);
            if (!progress.finished()) {
                importRegions(progress);
            }
        } catch (InterruptedException e) {
            LOGGER.info("Stopped importing {}, and will carry on next time", map);
        } catch (IOException | RuntimeException | Error e) {
            LOGGER.error("Couldn't import {}. It'll try again when the server next starts", map, e);
        }
    }

    private void importRegions(ImportProgress before) throws IOException, InterruptedException {
        final var regions = Region.in(regionFolder(), level.getRespawnData().pos());
        final var left = regions.size() - before.regions().size();
        LOGGER.info("Importing {}, with {} of its {} regions left", map, left, regions.size());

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
        LOGGER.info("Finished importing {}, after sending {} chunks", map, chunksSent);
    }

    private Path regionFolder() {
        final var world = level.getServer().getWorldPath(LevelResource.ROOT);
        return DimensionType.getStorageFolder(level.dimension(), world).resolve("region");
    }

    private void importTile(Tile tile) throws InterruptedException {
        final var start = System.nanoTime();
        final var chunks = read(tile);
        if (chunks.isEmpty()) {
            return;
        }

        send(ChunkMessage.write(chunks, level.getMinY()));
        chunksSent += chunks.size();
        Thread.sleep(pace.pauseAfter(chunks.size(), Duration.ofNanos(System.nanoTime() - start), tickLoad()));
    }

    // Leaves out a tile that can't be read, as the import would never get past it otherwise
    private List<VisibleChunk> read(Tile tile) throws InterruptedException {
        try {
            return reader.read(tile);
        } catch (RuntimeException e) {
            LOGGER.warn("Couldn't read {} of {}, so it's left off the map", tile, map, e);
            return List.of();
        }
    }

    // Keeps trying until the service has the message, as the import would have a gap otherwise
    private void send(byte[] message) throws InterruptedException {
        var retry = FIRST_RETRY;
        while (true) {
            try {
                service.sendChunks(map, message);
                return;
            } catch (IOException e) {
                // An exception's message can be empty, so its type has to be logged too
                final var seconds = retry.toSeconds();
                LOGGER.warn("Couldn't send {} to the service, so trying again in {}s: {}", map, seconds, e.toString());
            }
            Thread.sleep(retry);
            retry = nextRetry(retry);
        }
    }

    private static Duration nextRetry(Duration retry) {
        final var doubled = retry.multipliedBy(2);
        return doubled.compareTo(LONGEST_RETRY) < 0 ? doubled : LONGEST_RETRY;
    }

    private double tickLoad() {
        final var server = level.getServer();
        return (double) server.getAverageTickTimeNanos() / server.tickRateManager().nanosecondsPerTick();
    }

    private void reportIfDue(ImportProgress progress, int regionCount) {
        if (Duration.between(lastReport, Instant.now()).compareTo(BETWEEN_REPORTS) < 0) {
            return;
        }
        lastReport = Instant.now();
        final var done = progress.regions().size();
        LOGGER.info("Importing {}: {} of {} regions done, and {} chunks sent", map, done, regionCount, chunksSent);
    }
}
