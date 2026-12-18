package dev.seeruk.scry.connector.status;

import com.google.gson.JsonParser;
import com.sun.net.httpserver.HttpServer;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.ServiceClient;
import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;

public class StatusSenderGameTest {
    @GameTest
    public void sendsTheClocksThenThatTheServersStopping(GameTestHelper helper) throws IOException {
        final var server = helper.getLevel().getServer();
        final List<String> sent = new CopyOnWriteArrayList<>();
        final var service = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        service.createContext("/connector/worlds/one/status", exchange -> {
            sent.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
        });
        service.start();
        final var address = URI.create("http://127.0.0.1:" + service.getAddress().getPort());
        final var client = new ServiceClient(address, "one", "key");
        final var hidden = HiddenPlayers.read(Files.createTempDirectory("scry").resolve("hidden-players.json"));
        final var sender = new StatusSender(client, config(), Optional.of(hidden));

        sender.sendIfReady(server);
        // It waits for what's being sent before sending that the server's stopping
        sender.stop();

        helper.assertValueEqual(sent.size(), 2, "statuses sent");
        final var first = JsonParser.parseString(sent.getFirst()).getAsJsonObject();
        final var last = JsonParser.parseString(sent.getLast()).getAsJsonObject();
        helper.assertTrue(first.get("running").getAsBoolean(), "Said the server wasn't running");
        final var overworld = "\"id\":\"minecraft:overworld\"";
        helper.assertTrue(sent.getFirst().contains(overworld), "Didn't send the Overworld's clock");
        helper.assertFalse(last.get("running").getAsBoolean(), "Didn't say the server's stopping");
        hidden.stop();
        client.close();
        service.stop(0);
        helper.succeed();
    }

    private static ConnectorConfig config() {
        return new ConnectorConfig(
            new ConnectorConfig.Service(Optional.empty(), "", ""),
            List.of(),
            List.of(),
            new ConnectorConfig.AssetPack(false, List.of()),
            new ConnectorConfig.Imports(100),
            new ConnectorConfig.Changes(Duration.ofSeconds(2), Duration.ofSeconds(10), 4),
            new ConnectorConfig.Status(Duration.ofSeconds(1)),
            new ConnectorConfig.Players(true, true),
            new ConnectorConfig.Banners(true)
        );
    }
}
