package dev.seeruk.scry.connector.sending;

import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import com.mojang.serialization.Codec;
import com.mojang.serialization.JsonOps;
import com.mojang.serialization.codecs.RecordCodecBuilder;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.Optional;

/**
 * How far the service has been sent changes up to.
 *
 * @param time Every change from before it has been sent. It's to the second.
 */
record CaughtUp(Instant time) {
    private static final Codec<CaughtUp> CODEC = RecordCodecBuilder.create(instance -> instance.group(
        Codec.LONG.xmap(Instant::ofEpochSecond, Instant::getEpochSecond)
            .fieldOf("caught_up_to")
            .forGetter(CaughtUp::time)
    ).apply(instance, CaughtUp::new));

    /**
     * Reads how far it's caught up from a file, if it's there.
     *
     * @throws IOException if it can't be read, or isn't valid
     */
    static Optional<CaughtUp> read(Path file) throws IOException {
        if (!Files.exists(file)) {
            return Optional.empty();
        }
        try {
            return Optional.of(CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString(Files.readString(file)))
                .getOrThrow(JsonParseException::new));
        } catch (JsonParseException e) {
            throw new IOException("Invalid time in " + file, e);
        }
    }

    /**
     * Writes how far it's caught up to a file, only replacing one that's already there once it's
     * all been written.
     */
    void write(Path file) throws IOException {
        Files.createDirectories(file.getParent());
        final var partial = file.resolveSibling(file.getFileName() + ".partial");
        Files.writeString(partial, CODEC.encodeStart(JsonOps.INSTANCE, this).getOrThrow().toString());
        // Swaps them in one go, so there's never a moment without a file
        Files.move(partial, file, StandardCopyOption.ATOMIC_MOVE);
    }
}
