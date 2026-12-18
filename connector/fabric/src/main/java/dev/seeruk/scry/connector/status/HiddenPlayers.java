package dev.seeruk.scry.connector.status;

import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import com.mojang.serialization.Codec;
import com.mojang.serialization.DataResult;
import com.mojang.serialization.JsonOps;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import net.minecraft.core.UUIDUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The players that ops have hidden, kept in a file in the world's folder. It must only be used on
 * the server's main thread, and writes the file on another.
 */
public final class HiddenPlayers {
    private static final Logger LOGGER = LoggerFactory.getLogger(HiddenPlayers.class);
    private static final Codec<List<Hidden>> CODEC = Hidden.CODEC.listOf().fieldOf("players").codec();

    private final Path file;
    private final Map<UUID, Hidden> players;
    private final ExecutorService writer = Executors.newSingleThreadExecutor(
        Thread.ofPlatform().name("Scry hidden players").daemon().factory()
    );

    /**
     * How a player's hidden.
     */
    public enum Way {
        /** They're listed, but nothing's sent about where they are, as if they were invisible. */
        FROM_MAP("from_map"),
        /** Nothing's sent about them at all. */
        COMPLETELY("completely");

        private static final Codec<Way> CODEC = Codec.STRING.comapFlatMap(Way::parse, way -> way.key);

        private final String key;

        Way(String key) {
            this.key = key;
        }

        private static DataResult<Way> parse(String key) {
            return switch (key) {
                case "from_map" -> DataResult.success(FROM_MAP);
                case "completely" -> DataResult.success(COMPLETELY);
                default -> DataResult.error(() -> "A player can be hidden from_map or completely, not '" + key + "'");
            };
        }
    }

    /**
     * A player who's hidden.
     *
     * @param id Their UUID.
     * @param name Their name when they were hidden, to list them by.
     * @param way How they're hidden.
     */
    public record Hidden(UUID id, String name, Way way) {
        private static final Codec<Hidden> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            UUIDUtil.STRING_CODEC.fieldOf("id").forGetter(Hidden::id),
            Codec.STRING.fieldOf("name").forGetter(Hidden::name),
            Way.CODEC.fieldOf("hidden").forGetter(Hidden::way)
        ).apply(instance, Hidden::new));
    }

    private HiddenPlayers(Path file, Map<UUID, Hidden> players) {
        this.file = file;
        this.players = players;
    }

    /**
     * Reads who's hidden from a file, or starts with nobody if it isn't there.
     *
     * @throws IOException if it can't be read, or isn't valid
     */
    public static HiddenPlayers read(Path file) throws IOException {
        final var players = new HashMap<UUID, Hidden>();
        if (Files.exists(file)) {
            try {
                CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString(Files.readString(file)))
                    .getOrThrow(JsonParseException::new)
                    .forEach(hidden -> players.put(hidden.id(), hidden));
            } catch (JsonParseException e) {
                throw new IOException("Invalid hidden players in " + file, e);
            }
        }
        return new HiddenPlayers(file, players);
    }

    /**
     * Returns how a player's hidden, if they are.
     */
    public Optional<Way> wayOf(UUID player) {
        return Optional.ofNullable(players.get(player)).map(Hidden::way);
    }

    /**
     * Returns every player who's hidden, by name.
     */
    public List<Hidden> all() {
        return players.values().stream()
            .sorted(Comparator.comparing(Hidden::name, String.CASE_INSENSITIVE_ORDER))
            .toList();
    }

    /**
     * Hides a player, or changes how they're hidden, and writes the file soon.
     *
     * @param id Their UUID.
     * @param name Their name.
     * @param way How they're hidden.
     */
    public void hide(UUID id, String name, Way way) {
        players.put(id, new Hidden(id, name, way));
        writeSoon();
    }

    /**
     * Shows a player again, and writes the file soon if they were hidden.
     */
    public void show(UUID id) {
        if (players.remove(id) != null) {
            writeSoon();
        }
    }

    /**
     * Stops writing, after writing what's waiting to be.
     */
    public void stop() {
        writer.close();
    }

    private void writeSoon() {
        final var json = CODEC.encodeStart(JsonOps.INSTANCE, all()).getOrThrow().toString();
        writer.execute(() -> write(json));
    }

    // Only replaces the file once it's all been written
    private void write(String json) {
        try {
            Files.createDirectories(file.getParent());
            final var partial = file.resolveSibling(file.getFileName() + ".partial");
            Files.writeString(partial, json);
            Files.move(partial, file, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            LOGGER.error("Couldn't write who's hidden to {}, so it'll be lost when the server stops", file, e);
        }
    }
}
