package dev.seeruk.scry.connector.imports;

import com.sun.net.httpserver.HttpServer;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.ServiceClient;
import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.world.level.storage.LevelResource;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicInteger;

public class ImporterGameTest {
    // The service refuses the first message, as if it's still starting
    private static final int REFUSED = 1;

    // Game tests' ticks go as fast as they can, so it needs lots of them to wait for the retry
    @GameTest(maxTicks = 100_000)
    public void finishesOnceTheServiceIsThere(GameTestHelper helper) throws IOException {
        final var server = helper.getLevel().getServer();
        // So that there's something to import, as the test's world is new
        server.saveEverything(true, true, true);

        final var requests = new AtomicInteger();
        final var service = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        service.createContext("/connector/maps/overworld/chunks", exchange -> {
            exchange.getRequestBody().readAllBytes();
            final var count = requests.incrementAndGet();
            exchange.sendResponseHeaders(count > REFUSED ? 204 : 503, -1);
            exchange.close();
        });
        service.start();

        final var client = new ServiceClient(URI.create("http://127.0.0.1:" + service.getAddress().getPort()), "key");
        final var importer = new Importer(server, client, new ConnectorConfig.Imports(100_000));
        importer.startAgain();

        final var progress = server.getWorldPath(LevelResource.ROOT).resolve("scry/overworld-import.json");
        helper.succeedWhen(() -> {
            helper.assertTrue(isFinished(progress), "Still importing");
            helper.assertTrue(requests.get() > REFUSED, "Didn't send anything");
            importer.stop();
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
