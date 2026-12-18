package dev.seeruk.scry.connector.sending;

import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.ChunkMessage;
import dev.seeruk.scry.connector.service.Retries;
import dev.seeruk.scry.connector.service.ServiceClient;
import dev.seeruk.scry.connector.world.Tile;
import dev.seeruk.scry.connector.world.VisibleChunk;
import it.unimi.dsi.fastutil.longs.LongSet;
import net.minecraft.core.BlockPos;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.Level;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;

/**
 * Sends the service the chunks that have changed, a few tiles at a time. A tile is read with the
 * chunks around it, as it is in an import, so a chunk comes out the same either way. Once its maps
 * are added, it must only be used on one thread, which mustn't be the server's main thread.
 */
final class ChangeSender {
    private static final Logger LOGGER = LoggerFactory.getLogger(ChangeSender.class);

    private final MinecraftServer server;
    private final ServiceClient service;
    private final ChangedChunks changed;
    private final ConnectorConfig.Changes config;
    private final Path caughtUpFile;
    // The maps of each dimension that has any
    private final Map<ResourceKey<Level>, List<SentMap>> maps = new HashMap<>();
    // The tiles that have changed and not been read since, with when they first changed
    private final Map<DimensionTile, Instant> waiting = new HashMap<>();
    // When tiles were last read, for those that were read recently enough to have to wait
    private final Map<DimensionTile, Instant> lastRead = new HashMap<>();
    private Instant nextSend = Instant.now();

    private record DimensionTile(ResourceKey<Level> dimension, Tile tile) {}

    /**
     * @param server The server whose chunks have changed.
     * @param service Where to send the chunks.
     * @param changed The chunks that have changed.
     * @param config How to send them.
     * @param caughtUpFile Where to keep how far changes have been sent up to.
     */
    ChangeSender(
        MinecraftServer server,
        ServiceClient service,
        ChangedChunks changed,
        ConnectorConfig.Changes config,
        Path caughtUpFile
    ) {
        this.server = server;
        this.service = service;
        this.changed = changed;
        this.config = config;
        this.caughtUpFile = caughtUpFile;
    }

    /**
     * Adds a map to send changes for, before anything's sent.
     */
    void add(SentMap map) {
        maps.computeIfAbsent(map.level().dimension(), _ -> new ArrayList<>()).add(map);
    }

    /**
     * Counts every chunk that's been saved since changes were last caught up to as changed, as the
     * server could have stopped before they were sent. If nothing's been caught up to yet, it
     * starts from now.
     */
    void catchUp() throws IOException {
        final var caughtUp = CaughtUp.read(caughtUpFile);
        if (caughtUp.isEmpty()) {
            new CaughtUp(Instant.now()).write(caughtUpFile);
            return;
        }

        final var since = caughtUp.get().time();
        var count = 0;
        for (final var dimensionMaps : maps.values()) {
            final var level = dimensionMaps.getFirst().level();
            final var folder = Region.folder(level);
            for (final var region : Region.in(folder, BlockPos.ZERO)) {
                final var saved = region.chunksSavedSince(folder, since);
                changed.addSince(level.dimension(), saved, since);
                count += saved.size();
            }
        }
        LOGGER.info("Catching up on {} chunks that have been saved since changes were last sent", count);
    }

    /**
     * Sends changes until some time has passed, whenever they're due, and waits for the rest of it.
     *
     * @param pause How long to take.
     */
    void sendDuring(Duration pause) throws InterruptedException {
        final var end = Instant.now().plus(pause);
        while (nextSend.isBefore(end)) {
            sleepUntil(nextSend);
            sendDue();
        }
        sleepUntil(end);
    }

    /**
     * Sends changes whenever they're due, until the thread is interrupted.
     */
    void sendForever() throws InterruptedException {
        while (true) {
            sleepUntil(nextSend);
            sendDue();
        }
    }

    private static void sleepUntil(Instant time) throws InterruptedException {
        final var left = Duration.between(Instant.now(), time);
        if (left.isPositive()) {
            Thread.sleep(left);
        }
    }

    // Reads the tiles that have waited longest, and sends whatever's different in them. Every
    // change from before the chunks were taken is then either sent or waiting, so that's caught up
    // to, unless one that's waiting is older. If it's interrupted, the tiles wait to be read again,
    // and if anything else goes wrong, they're left as they are, as they'd likely fail again.
    private void sendDue() throws InterruptedException {
        final var start = Instant.now();
        final var taken = changed.takeAll();
        addWaiting(taken);
        forgetOldReads(start);

        final var tiles = tilesToRead();
        waiting.keySet().removeAll(tiles.keySet());
        try {
            sendChanges(tiles.keySet());
        } catch (InterruptedException e) {
            waiting.putAll(tiles);
            throw e;
        } catch (RuntimeException e) {
            LOGGER.error("Couldn't send the changes in {}, so they're left off the map", tiles.keySet(), e);
        }
        tiles.keySet().forEach(tile -> lastRead.put(tile, start));

        final var oldestWaiting = waiting.values().stream().min(Comparator.naturalOrder());
        writeCaughtUp(oldestWaiting.filter(time -> time.isBefore(start)).orElse(start));
        nextSend = start.plus(Pace.between(config.betweenSends(), Pace.tickLoad(server)));
    }

    // A changed chunk changes what's seen in each tile that it's in or at the edge of. A tile
    // that's already waiting keeps the earlier time.
    private void addWaiting(ChangedChunks.Taken taken) {
        final var since = taken.oldest().orElseGet(Instant::now);
        taken.chunks().forEach((dimension, chunks) -> {
            if (!maps.containsKey(dimension)) {
                return;
            }
            for (final var tile : tilesAround(chunks)) {
                waiting.merge(new DimensionTile(dimension, tile), since, (was, now) -> was.isBefore(now) ? was : now);
            }
        });
    }

    private static List<Tile> tilesAround(LongSet chunks) {
        final var tiles = new HashSet<Tile>();
        for (final var chunk : chunks) {
            final var x = ChunkPos.getX(chunk);
            final var z = ChunkPos.getZ(chunk);
            for (var dz = -1; dz <= 1; dz++) {
                for (var dx = -1; dx <= 1; dx++) {
                    tiles.add(Tile.containing(new ChunkPos(x + dx, z + dz)));
                }
            }
        }
        return List.copyOf(tiles);
    }

    private void forgetOldReads(Instant now) {
        lastRead.values().removeIf(time -> !time.plus(config.betweenReads()).isAfter(now));
    }

    // Finds the tiles that have waited longest, other than those that were read too recently, with
    // when they first changed
    private Map<DimensionTile, Instant> tilesToRead() {
        final var tiles = new HashMap<DimensionTile, Instant>();
        waiting.entrySet().stream()
            .filter(entry -> !lastRead.containsKey(entry.getKey()))
            .sorted(Map.Entry.comparingByValue())
            .limit(config.tilesPerSend())
            .forEach(entry -> tiles.put(entry.getKey(), entry.getValue()));
        return tiles;
    }

    private void sendChanges(Collection<DimensionTile> tiles) throws InterruptedException {
        for (final var entry : maps.entrySet()) {
            for (final var map : entry.getValue()) {
                final var different = new ArrayList<VisibleChunk>();
                for (final var tile : tiles) {
                    if (tile.dimension().equals(entry.getKey())) {
                        different.addAll(differentChunks(map, tile.tile()));
                    }
                }
                send(map, different);
            }
        }
    }

    // Leaves out a tile that can't be read, as it'd never stop being tried otherwise
    private static List<VisibleChunk> differentChunks(SentMap map, Tile tile) throws InterruptedException {
        final List<VisibleChunk> chunks;
        try {
            chunks = map.reader().read(tile);
        } catch (RuntimeException e) {
            LOGGER.warn("Couldn't read {} of {}, so its changes are left off the map", tile, map.id(), e);
            return List.of();
        }
        return chunks.stream().filter(map::isDifferent).toList();
    }

    // Only keeps their hashes once they're sent, so they're sent again if it's interrupted
    private void send(SentMap map, List<VisibleChunk> chunks) throws InterruptedException {
        if (chunks.isEmpty()) {
            return;
        }
        final var message = ChunkMessage.write(chunks, map.level().getMinY());
        Retries.sendUntilAccepted(map.id(), () -> service.sendChunks(map.id(), message));
        map.recordSent(chunks);
    }

    private void writeCaughtUp(Instant time) {
        try {
            new CaughtUp(time).write(caughtUpFile);
        } catch (IOException e) {
            LOGGER.warn("Couldn't save how far changes have been sent, so more might be sent again next time", e);
        }
    }
}
