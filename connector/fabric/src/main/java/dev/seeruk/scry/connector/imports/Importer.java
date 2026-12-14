package dev.seeruk.scry.connector.imports;

import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.ServiceClient;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.storage.LevelResource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/**
 * Runs the Overworld's import in the background. It must only be used on the server's main thread.
 */
public final class Importer {
    private static final Logger LOGGER = LoggerFactory.getLogger(Importer.class);
    private static final String OVERWORLD = "overworld";
    private static final Duration LONGEST_STOP = Duration.ofSeconds(5);

    private final MinecraftServer server;
    private final ServiceClient service;
    private final ImportPace pace;
    // With only one thread, an import can't start until the one before it has stopped
    private final ExecutorService background = Executors.newSingleThreadExecutor(
        Thread.ofPlatform().name("Scry import").daemon().priority(Thread.MIN_PRIORITY).factory()
    );
    private Future<?> current = CompletableFuture.completedFuture(null);

    public Importer(MinecraftServer server, ServiceClient service, ConnectorConfig.Imports config) {
        this.server = server;
        this.service = service;
        this.pace = new ImportPace(config.chunksPerSecond());
    }

    /**
     * Starts the import, or carries on with it, unless it's already finished.
     */
    public void start() {
        current = background.submit(newImport()::carryOn);
    }

    /**
     * Forgets how far the import has got, and starts it again.
     */
    public void startAgain() {
        current.cancel(true);
        current = background.submit(newImport()::startAgain);
    }

    private Import newImport() {
        final var progress = server.getWorldPath(LevelResource.ROOT).resolve("scry/" + OVERWORLD + "-import.json");
        return new Import(server.overworld(), OVERWORLD, service, pace, progress);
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
