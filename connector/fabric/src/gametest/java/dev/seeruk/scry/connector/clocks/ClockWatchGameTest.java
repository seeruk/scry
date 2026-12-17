package dev.seeruk.scry.connector.clocks;

import com.sun.net.httpserver.HttpServer;
import dev.seeruk.scry.connector.service.ServiceClient;
import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.core.registries.Registries;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.resources.Identifier;
import net.minecraft.resources.ResourceKey;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

public class ClockWatchGameTest {
    @GameTest
    public void sendsTheTimesAgainOnlyOnceTheyJump(GameTestHelper helper) throws IOException {
        final var server = helper.getLevel().getServer();
        final List<String> sent = new CopyOnWriteArrayList<>();
        final var service = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        service.createContext("/connector/worlds/one/clocks", exchange -> {
            sent.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
        });
        service.start();
        final var address = URI.create("http://127.0.0.1:" + service.getAddress().getPort());
        final var client = new ServiceClient(address, "one", "key");
        final var watch = new ClockWatch(client);
        final var overworld = server.registryAccess().lookupOrThrow(Registries.WORLD_CLOCK)
            .getOrThrow(ResourceKey.create(Registries.WORLD_CLOCK, Identifier.withDefaultNamespace("overworld")));

        watch.sendIfDue(server);
        // Nothing has changed yet, so this isn't sent
        watch.sendIfDue(server);
        server.clockManager().addTicks(overworld, 6000);
        watch.sendIfDue(server);

        helper.succeedWhen(() -> {
            helper.assertValueEqual(sent.size(), 2, "times sent");
            boolean sentOverworld = sent.getFirst().contains("\"id\":\"minecraft:overworld\"");
            helper.assertTrue(sentOverworld, "Didn't send the Overworld's clock");
            watch.stop();
            client.close();
            service.stop(0);
        });
    }
}
