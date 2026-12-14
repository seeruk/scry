package dev.seeruk.scry.connector.looks;

import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.Retries;
import dev.seeruk.scry.connector.service.ServiceClient;
import net.minecraft.core.HolderLookup;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Path;

/**
 * Sends the service what maps are drawn with, in the background: how the server's biomes look, and
 * an asset pack.
 */
public final class LooksSender {
    private static final Logger LOGGER = LoggerFactory.getLogger(LooksSender.class);

    private final HolderLookup.Provider registries;
    private final ServiceClient service;
    private final ConnectorConfig.AssetPack config;
    private final Path serverFolder;
    private final Thread background = Thread.ofPlatform()
        .name("Scry looks")
        .daemon()
        .priority(Thread.MIN_PRIORITY)
        .unstarted(this::send);

    /**
     * @param registries Has the server's biomes.
     * @param service Where to send everything.
     * @param config How to make the asset pack.
     * @param serverFolder The folder that the server runs in.
     */
    public LooksSender(
        HolderLookup.Provider registries, ServiceClient service, ConnectorConfig.AssetPack config, Path serverFolder
    ) {
        this.registries = registries;
        this.service = service;
        this.config = config;
        this.serverFolder = serverFolder.toAbsolutePath();
    }

    /**
     * Starts sending everything. This can only be done once.
     */
    public void start() {
        background.start();
    }

    /**
     * Stops sending anything that's left, without waiting for it to stop.
     */
    public void stop() {
        background.interrupt();
    }

    private void send() {
        try {
            final var biomes = BiomeLooks.write(registries);
            Retries.sendUntilAccepted("biomes", () -> service.sendBiomes(biomes));
            if (config.eulaAccepted()) {
                sendAssetPack();
            } else {
                LOGGER.warn("The Minecraft EULA hasn't been accepted in config/scry/config.yml, so no asset pack is "
                    + "made. Maps can't be drawn without one, unless you've given the service one yourself");
            }
        } catch (InterruptedException e) {
            LOGGER.info("Stopped sending what maps are drawn with, and will start again next time");
        } catch (IOException | RuntimeException | Error e) {
            LOGGER.error("Couldn't make what maps are drawn with. It'll try again when the server next starts", e);
        }
    }

    private void sendAssetPack() throws IOException, InterruptedException {
        final var resourcePacks = config.resourcePacks().stream().map(serverFolder::resolve).toList();
        final var exporter = new AssetExporter(AssetExporter.bundled(), serverFolder.resolve("scry"), resourcePacks);
        final var pack = exporter.export();
        Retries.sendUntilAccepted("the asset pack", () -> {
            if (service.sendAssetPackIfNew(pack)) {
                LOGGER.info("Sent the service a new asset pack");
            }
        });
    }
}
