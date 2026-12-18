package dev.seeruk.scry.connector.sending;

import dev.seeruk.scry.connector.world.TileReader;
import dev.seeruk.scry.connector.world.VisibleChunk;
import it.unimi.dsi.fastutil.longs.Long2LongOpenHashMap;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.ChunkPos;

import java.util.List;

/**
 * A map whose chunks are sent to the service, by its import and as they change. It must only be
 * used on one thread.
 *
 * @param id The map's ID.
 * @param level The dimension that it's a map of.
 * @param reader What reads its tiles.
 * @param hashes A hash of each chunk that's been sent, as {@link VisibleChunk#contentHash()} gives
 *     it, by its position, as {@link ChunkPos#pack()} gives it.
 */
record SentMap(String id, ServerLevel level, TileReader reader, Long2LongOpenHashMap hashes) {
    SentMap(String id, ServerLevel level, TileReader reader) {
        this(id, level, reader, new Long2LongOpenHashMap());
    }

    /**
     * Returns whether a chunk is different from when it was last sent, or hasn't been sent.
     */
    boolean isDifferent(VisibleChunk chunk) {
        final var key = chunk.pos().pack();
        return !hashes.containsKey(key) || hashes.get(key) != chunk.contentHash();
    }

    /**
     * Keeps the hashes of chunks that the service has accepted.
     */
    void recordSent(List<VisibleChunk> chunks) {
        chunks.forEach(chunk -> hashes.put(chunk.pos().pack(), chunk.contentHash()));
    }
}
