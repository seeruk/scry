package dev.seeruk.scry.connector.sending;

import com.sun.net.httpserver.HttpServer;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.ServiceClient;
import dev.seeruk.scry.connector.world.MapKind;
import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.resources.Identifier;
import net.minecraft.world.level.storage.LevelResource;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

public class ChunkSenderGameTest {
    // The service refuses the first message, as if it's still starting
    private static final int REFUSED = 1;
    private static final ConnectorConfig.MapSettings OVERWORLD = new ConnectorConfig.MapSettings(
        "overworld", "Overworld", Identifier.withDefaultNamespace("overworld"), MapKind.SURFACE, Optional.empty()
    );

    // Game tests' ticks go as fast as they can, so it needs lots of them to wait for the retry
    @GameTest(maxTicks = 100_000)
    public void finishesOnceTheServiceIsThere(GameTestHelper helper) throws IOException {
        final var server = helper.getLevel().getServer();
        // So that there's something to import, as the test's world is new
        server.saveEverything(true, true, true);

        final var requests = new AtomicInteger();
        final var list = new AtomicReference<String>("");
        final var service = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        service.createContext("/connector/worlds/one/maps", exchange -> {
            list.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
        });
        service.createContext("/connector/worlds/one/maps/overworld/chunks", exchange -> {
            exchange.getRequestBody().readAllBytes();
            final var count = requests.incrementAndGet();
            exchange.sendResponseHeaders(count > REFUSED ? 204 : 503, -1);
            exchange.close();
        });
        service.start();

        final var address = URI.create("http://127.0.0.1:" + service.getAddress().getPort());
        final var client = new ServiceClient(address, "one", "key");
        final var config = new ConnectorConfig(
            new ConnectorConfig.Service(Optional.of(address), "one", "key"),
            List.of(OVERWORLD),
            List.of(
                new ConnectorConfig.DimensionSettings(Identifier.withDefaultNamespace("overworld"), "The Surface"),
                new ConnectorConfig.DimensionSettings(Identifier.withDefaultNamespace("the_nether"), "Hell")
            ),
            new ConnectorConfig.AssetPack(false, List.of()),
            new ConnectorConfig.Imports(100_000),
            new ConnectorConfig.Changes(Duration.ofSeconds(2), Duration.ofSeconds(10), 4),
            new ConnectorConfig.Status(Duration.ofSeconds(1)),
            new ConnectorConfig.Players(true, true),
            new ConnectorConfig.Banners(true)
        );
        final var sender = new ChunkSender(server, client, config, new ChangedChunks());
        sender.startAgain();

        final var progress = server.getWorldPath(LevelResource.ROOT).resolve("scry/overworld-import.json");
        helper.succeedWhen(() -> {
            helper.assertTrue(isFinished(progress), "Still importing");
            helper.assertTrue(requests.get() > REFUSED, "Didn't send anything");
            helper.assertTrue(list.get().contains("\"id\":\"overworld\""), "Didn't send the list of maps");
            helper.assertTrue(list.get().contains("\"The Surface\""), "Didn't send the Overworld's name");
            // The Nether has no map, so it isn't named
            helper.assertFalse(list.get().contains("Hell"), "Sent the Nether's name");
            sender.stop();
            client.close();
            service.stop(0);
        });
    }

    private static boolean isFinished(Path progress) {
        try {
            return ImportProgress.read(progress).finished();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
