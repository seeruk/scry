package dev.seeruk.scry.connector.imports;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.looks.Lighting;
import dev.seeruk.scry.connector.service.Retries;
import dev.seeruk.scry.connector.service.ServiceClient;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.storage.LevelResource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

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
 * Tells the service which maps there are, then runs their imports in the background, one at a time.
 * It must only be used on the server's main thread.
 */
public final class Importer {
    private static final Logger LOGGER = LoggerFactory.getLogger(Importer.class);
    private static final Duration LONGEST_STOP = Duration.ofSeconds(5);

    private final MinecraftServer server;
    private final ServiceClient service;
    private final ImportPace pace;
    // Only the maps of dimensions that the server has, in the config's order
    private final Map<ConnectorConfig.MapSettings, ServerLevel> maps = new LinkedHashMap<>();
    // With only one thread, an import can't start until the one before it has stopped
    private final ExecutorService background = Executors.newSingleThreadExecutor(
        Thread.ofPlatform().name("Scry import").daemon().priority(Thread.MIN_PRIORITY).factory()
    );
    private Future<?> current = CompletableFuture.completedFuture(null);

    /**
     * @param server The server whose dimensions are imported.
     * @param service Where to send the maps.
     * @param maps The maps to import. Any of a dimension that the server doesn't have are left out.
     * @param config How to import them.
     */
    public Importer(
        MinecraftServer server,
        ServiceClient service,
        List<ConnectorConfig.MapSettings> maps,
        ConnectorConfig.Imports config
    ) {
        this.server = server;
        this.service = service;
        this.pace = new ImportPace(config.chunksPerSecond());
        for (final var map : maps) {
            final var level = server.getLevel(ResourceKey.create(Registries.DIMENSION, map.dimension()));
            if (level == null) {
                LOGGER.warn("The server has no dimension {}, so the map {} is left out", map.dimension(), map.id());
            } else {
                this.maps.put(map, level);
            }
        }
    }

    /**
     * Starts each map's import, or carries on with it, unless it's already finished.
     */
    public void start() {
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

    // Stops what's running, then sends the list of maps again in case it's been missed, as the import
    // that stopped could have been doing that
    private void run(List<ConnectorConfig.MapSettings> imported, Consumer<Import> how) {
        current.cancel(true);
        current = background.submit(() -> {
            try {
                final var list = mapList();
                Retries.sendUntilAccepted("the list of maps", () -> service.sendMaps(list));
            } catch (InterruptedException e) {
                return;
            }
            for (final var map : imported) {
                how.accept(newImport(map));
                if (Thread.currentThread().isInterrupted()) {
                    return;
                }
            }
        });
    }

    private Import newImport(ConnectorConfig.MapSettings map) {
        final var progress = server.getWorldPath(LevelResource.ROOT).resolve("scry/" + map.id() + "-import.json");
        return new Import(maps.get(map), map, service, pace, progress);
    }

    // The maps as visitors see them, with which blocks are on each, how far apart things are in each,
    // compared to the others, and how they're lit
    private String mapList() {
        final var list = new JsonArray();
        maps.forEach((settings, level) -> {
            final var map = new JsonObject();
            map.addProperty("id", settings.id());
            map.addProperty("name", settings.name());
            map.addProperty("dimension", settings.dimension().toString());
            map.addProperty("kind", settings.kind().key());
            map.addProperty("scale", level.dimensionType().coordinateScale());
            map.add("lighting", Lighting.of(level).toJson());
            list.add(map);
        });
        final var json = new JsonObject();
        json.add("maps", list);
        return json.toString();
    }

    /**
     * Stops the import for good, so that another importer can carry on with it later. Waits up to 5
     * seconds for it to stop.
     */
    public void stop() {
        background.shutdownNow();
        try {
            if (!background.awaitTermination(LONGEST_STOP.toSeconds(), TimeUnit.SECONDS)) {
                LOGGER.warn("The import is taking too long to stop, so it's been left to finish by itself");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
