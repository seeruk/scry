package dev.seeruk.scry.connector.sending;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.looks.Lighting;
import dev.seeruk.scry.connector.service.Formats;
import dev.seeruk.scry.connector.service.Retries;
import dev.seeruk.scry.connector.service.ServiceClient;
import dev.seeruk.scry.connector.world.TileReader;
import dev.seeruk.scry.connector.world.Workspace;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.storage.LevelResource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * Tells the service which maps there are, then sends their chunks in the background, all on one
 * thread, so they reach the service in the order they're read. That's the maps' imports, one at a
 * time, with changes sent between their tiles, then changes from then on. It must only be used on
 * the server's main thread.
 */
public final class ChunkSender {
    private static final Logger LOGGER = LoggerFactory.getLogger(ChunkSender.class);
    private static final Duration LONGEST_STOP = Duration.ofSeconds(5);

    private final MinecraftServer server;
    private final ServiceClient service;
    private final Pace pace;
    // Only the maps of dimensions that the server has, in the config's order
    private final Map<ConnectorConfig.MapSettings, SentMap> maps = new LinkedHashMap<>();
    private final List<ConnectorConfig.DimensionSettings> dimensions;
    private final ChangeSender changes;
    // With only one thread, sending can't start again until it's stopped
    private final ExecutorService background = Executors.newSingleThreadExecutor(
        Thread.ofPlatform().name("Scry sender").daemon().priority(Thread.MIN_PRIORITY).factory()
    );
    private Future<?> current = CompletableFuture.completedFuture(null);

    /**
     * @param server The server whose dimensions are sent.
     * @param service Where to send the maps.
     * @param config The maps to send, and how. Any of a dimension that the server doesn't have are
     *     left out.
     * @param changed The chunks that have changed.
     */
    public ChunkSender(MinecraftServer server, ServiceClient service, ConnectorConfig config, ChangedChunks changed) {
        this.server = server;
        this.service = service;
        this.pace = new Pace(config.imports().chunksPerSecond());
        this.dimensions = config.dimensions();
        final var caughtUpFile = server.getWorldPath(LevelResource.ROOT).resolve("scry/changes.json");
        this.changes = new ChangeSender(server, service, changed, config.changes(), caughtUpFile);

        final var workspace = new Workspace();
        for (final var map : config.maps()) {
            final var dimension = ResourceKey.create(Registries.DIMENSION, map.dimension());
            final var level = server.getLevel(dimension);
            if (level == null) {
                LOGGER.warn("The server has no dimension {}, so the map {} is left out", map.dimension(), map.id());
                continue;
            }
            final var reader = new TileReader(level, map.kind(), map.cutAbove(), workspace, config.banners().shown());
            final var sent = new SentMap(map.id(), level, reader);
            this.maps.put(map, sent);
            this.changes.add(sent);
        }
    }

    /**
     * Catches up on changes from while the server was stopped, then starts each map's import, or
     * carries on with it, unless it's already finished.
     */
    public void start() {
        // On its own, so it's done even if what's run next is stopped
        background.submit(this::catchUp);
        run(List.copyOf(maps.keySet()), Import::carryOn);
    }

    /**
     * Forgets how far every map's import has got, and starts them again.
     */
    public void startAgain() {
        run(List.copyOf(maps.keySet()), Import::startAgain);
    }

    /**
     * Forgets how far a map's import has got, and starts it again. Any other import that hadn't
     * finished carries on when the server next starts.
     *
     * @return Whether there's a map with the ID.
     */
    public boolean startAgain(String id) {
        final var map = maps.keySet().stream().filter(settings -> settings.id().equals(id)).findFirst();
        map.ifPresent(settings -> run(List.of(settings), Import::startAgain));
        return map.isPresent();
    }

    // Stops what's running, then sends the list of maps again in case it's been missed, as what
    // stopped could have been doing that
    private void run(List<ConnectorConfig.MapSettings> imported, Consumer<Import> how) {
        current.cancel(true);
        current = background.submit(() -> {
            try {
                importThenSendChanges(imported, how);
            } catch (InterruptedException e) {
                // It's been stopped
            } catch (RuntimeException e) {
                LOGGER.error("Stopped sending maps, so they'll only change when the server next starts", e);
            }
        });
    }

    private void importThenSendChanges(List<ConnectorConfig.MapSettings> imported, Consumer<Import> how)
        throws InterruptedException {
        final var list = mapList();
        Retries.sendUntilAccepted("the list of maps", () -> service.sendMaps(list));
        for (final var map : imported) {
            how.accept(newImport(map));
            if (Thread.currentThread().isInterrupted()) {
                return;
            }
        }
        changes.sendForever();
    }

    private void catchUp() {
        try {
            changes.catchUp();
        } catch (IOException | RuntimeException e) {
            LOGGER.error("Couldn't find what's changed since the server last ran, so it's left out", e);
        }
    }

    private Import newImport(ConnectorConfig.MapSettings map) {
        final var progress = server.getWorldPath(LevelResource.ROOT).resolve("scry/" + map.id() + "-import.json");
        return new Import(maps.get(map), service, pace, progress, changes);
    }

    // The maps as visitors see them, with which blocks are on each, how far apart things are in each,
    // compared to the others, and how they're lit. It also has the names that the config gives the
    // maps' dimensions, leaving out dimensions with no map, as they aren't shown.
    private String mapList() {
        final var list = new JsonArray();
        maps.forEach((settings, sent) -> {
            final var level = sent.level();
            final var map = new JsonObject();
            map.addProperty("id", settings.id());
            map.addProperty("name", settings.name());
            map.addProperty("dimension", settings.dimension().toString());
            map.addProperty("kind", settings.kind().key());
            map.addProperty("scale", level.dimensionType().coordinateScale());
            map.add("lighting", Lighting.of(level).toJson());
            list.add(map);
        });
        final var mapped = maps.keySet().stream().map(ConnectorConfig.MapSettings::dimension).toList();
        final var names = new JsonArray();
        for (final var dimension : dimensions) {
            if (!mapped.contains(dimension.id())) {
                continue;
            }
            final var name = new JsonObject();
            name.addProperty("id", dimension.id().toString());
            name.addProperty("name", dimension.name());
            names.add(name);
        }
        final var json = new JsonObject();
        json.addProperty("format", Formats.MAPS);
        json.add("maps", list);
        json.add("dimensions", names);
        return json.toString();
    }

    /**
     * Stops sending for good, so that another sender can carry on later. Waits up to 5 seconds for
     * it to stop.
     */
    public void stop() {
        background.shutdownNow();
        try {
            if (!background.awaitTermination(LONGEST_STOP.toSeconds(), TimeUnit.SECONDS)) {
                LOGGER.warn("Sending is taking too long to stop, so it's been left to finish by itself");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
