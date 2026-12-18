package dev.seeruk.scry.connector.sending;

import it.unimi.dsi.fastutil.longs.LongOpenHashSet;
import it.unimi.dsi.fastutil.longs.LongSet;
import net.minecraft.resources.ResourceKey;
import net.minecraft.world.level.Level;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

/**
 * The chunks that have changed since they were last read, in each dimension. It's safe to use on
 * several threads at once, though chunks that have just changed must only be added on the server's
 * main thread.
 */
public final class ChangedChunks {
    private Map<ResourceKey<Level>, LongSet> chunks = new HashMap<>();
    // When the oldest change that's still here happened, if there are any
    private Optional<Instant> oldest = Optional.empty();
    // How many times the chunks have been taken
    private volatile long takes;
    // The chunk that was last added by `add`, and `takes` when it was. They're only used on the
    // server's main thread.
    private ResourceKey<Level> lastDimension;
    private long lastChunk;
    private long lastTakes = -1;

    /**
     * Some chunks that have changed, and when.
     *
     * @param chunks The chunks in each dimension, as
     *     {@link net.minecraft.world.level.ChunkPos#pack()} gives them.
     * @param oldest When the oldest of them changed, if there are any.
     */
    record Taken(Map<ResourceKey<Level>, LongSet> chunks, Optional<Instant> oldest) {}

    /**
     * Adds a chunk that's just changed, on the server's main thread. It does nothing if the chunk's
     * the one it last added and it's still here, so it's quick to add the same chunk many times.
     *
     * @param dimension The dimension that it's in.
     * @param chunk The chunk, as {@link net.minecraft.world.level.ChunkPos#pack()} gives it.
     */
    public void add(ResourceKey<Level> dimension, long chunk) {
        // Read first, so a take that happens while it's added makes the next one add it again
        final var taken = takes;
        if (chunk == lastChunk && taken == lastTakes && dimension == lastDimension) {
            return;
        }
        synchronized (this) {
            if (oldest.isEmpty()) {
                oldest = Optional.of(Instant.now());
            }
            chunks.computeIfAbsent(dimension, _ -> new LongOpenHashSet()).add(chunk);
        }
        lastDimension = dimension;
        lastChunk = chunk;
        lastTakes = taken;
    }

    /**
     * Adds chunks that have changed at some point since a time.
     *
     * @param dimension The dimension that they're in.
     * @param changed The chunks, as {@link net.minecraft.world.level.ChunkPos#pack()} gives them.
     * @param since The time that they've changed since.
     */
    synchronized void addSince(ResourceKey<Level> dimension, LongSet changed, Instant since) {
        if (changed.isEmpty()) {
            return;
        }
        if (oldest.isEmpty() || since.isBefore(oldest.get())) {
            oldest = Optional.of(since);
        }
        chunks.computeIfAbsent(dimension, _ -> new LongOpenHashSet()).addAll(changed);
    }

    /**
     * Takes every chunk that's here, so that it's empty, until more change. It's one step, so that
     * no change can be added between reading the chunks and emptying it.
     */
    synchronized Taken takeAll() {
        takes++;
        final var taken = new Taken(chunks, oldest);
        chunks = new HashMap<>();
        oldest = Optional.empty();
        return taken;
    }
}
