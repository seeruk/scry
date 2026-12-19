package dev.seeruk.scry.connector.service;

import com.google.gson.JsonObject;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;

/**
 * Utilities for standing in for the service in game tests.
 */
public final class FakeService {
    private FakeService() {}

    /**
     * Returns a service on a free port, which reads every format that the connector sends. It isn't
     * started, so that the test can add what else it replies to.
     */
    public static HttpServer create() throws IOException {
        final var service = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        service.createContext("/connector/formats", FakeService::replyWithFormats);
        return service;
    }

    /**
     * Returns a client that's started, for the world {@code one}, with the key {@code key}.
     *
     * @param service The service to send to, from {@link #create}.
     */
    public static ServiceClient client(HttpServer service) {
        final var address = URI.create("http://127.0.0.1:" + service.getAddress().getPort());
        final var client = new ServiceClient(address, "one", "key");
        client.start();
        return client;
    }

    private static void replyWithFormats(HttpExchange exchange) throws IOException {
        final var formats = new JsonObject();
        formats.addProperty("maps", Formats.MAPS);
        formats.addProperty("chunks", Formats.CHUNKS);
        formats.addProperty("asset_pack", Formats.ASSET_PACK);
        formats.addProperty("biomes", Formats.BIOMES);
        formats.addProperty("status", Formats.STATUS);
        formats.addProperty("layers", Formats.LAYERS);
        final var body = formats.toString().getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(200, body.length);
        exchange.getResponseBody().write(body);
        exchange.close();
    }
}
