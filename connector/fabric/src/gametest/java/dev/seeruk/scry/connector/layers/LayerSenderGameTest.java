package dev.seeruk.scry.connector.layers;

import dev.seeruk.scry.api.Area;
import dev.seeruk.scry.api.Layer;
import dev.seeruk.scry.api.Rectangle;
import dev.seeruk.scry.api.ScryLayers;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.FakeService;
import dev.seeruk.scry.connector.world.MapKind;
import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.resources.Identifier;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;

public class LayerSenderGameTest {
    // The service asks the connector to wait after the first message, as if it came too soon
    private static final int TOO_SOON = 1;

    // Game tests' ticks go as fast as they can, so it needs lots of them to wait for the service
    @GameTest(maxTicks = 100_000)
    public void sendsTheNewestLayersOnceTheServiceTakesThem(GameTestHelper helper) throws IOException {
        final List<String> sent = new CopyOnWriteArrayList<>();
        final var service = FakeService.create();
        service.createContext("/connector/worlds/one/layers", exchange -> {
            sent.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            if (sent.size() <= TOO_SOON) {
                exchange.getResponseHeaders().set("Retry-After", "1");
                exchange.sendResponseHeaders(429, -1);
            } else {
                exchange.sendResponseHeaders(204, -1);
            }
            exchange.close();
        });
        service.start();
        final var client = FakeService.client(service);
        final var sender = new LayerSender(client, config());

        ScryLayers.set(new Layer("scry-gametest:zones", "Zones", List.of(
            new Area("minecraft:overworld", "Zone", List.of(Rectangle.chunk(0, 0)))
        )));
        sender.start();
        ScryLayers.set(new Layer("scry-gametest:claims", "Claims", List.of()));

        helper.succeedWhen(() -> {
            helper.assertTrue(sent.size() > TOO_SOON, "Didn't send them again after waiting");
            final var last = sent.getLast();
            helper.assertTrue(last.contains("\"name\":\"Zone\""), "Didn't send the first layer's area");
            helper.assertTrue(last.contains("\"id\":\"scry-gametest:claims\""), "Didn't send the newest layer");
            sender.stop();
            ScryLayers.remove("scry-gametest:zones");
            ScryLayers.remove("scry-gametest:claims");
            client.close();
            service.stop(0);
        });
    }

    private static ConnectorConfig config() {
        return new ConnectorConfig(
            new ConnectorConfig.Service(Optional.empty(), "", ""),
            List.of(new ConnectorConfig.MapSettings(
                "overworld", "Overworld", Identifier.withDefaultNamespace("overworld"), MapKind.SURFACE,
                Optional.empty()
            )),
            List.of(),
            new ConnectorConfig.AssetPack(false, List.of()),
            new ConnectorConfig.Imports(100),
            new ConnectorConfig.Changes(Duration.ofSeconds(2), Duration.ofSeconds(10), 4),
            new ConnectorConfig.Status(Duration.ofSeconds(1)),
            new ConnectorConfig.Players(true, true),
            new ConnectorConfig.Banners(true),
            new ConnectorConfig.Layers(List.of())
        );
    }
}
