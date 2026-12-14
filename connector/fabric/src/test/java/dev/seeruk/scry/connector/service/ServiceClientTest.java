package dev.seeruk.scry.connector.service;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

public class ServiceClientTest {
    private record Request(String method, String path, String key, byte[] body) {}

    private final List<Request> requests = new ArrayList<>();
    private int status = 200;
    private boolean stalls;
    private HttpServer service;

    @BeforeEach
    void startService() throws IOException {
        service = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        service.createContext("/", this::reply);
        service.start();
    }

    @AfterEach
    void stopService() {
        service.stop(0);
    }

    @Test
    void sendsChunksWithTheKey() throws IOException, InterruptedException {
        send("");

        final var request = requests.getFirst();
        assertEquals("POST", request.method());
        assertEquals("/connector/maps/overworld/chunks", request.path());
        assertEquals("Bearer secret", request.key());
        assertArrayEquals(new byte[]{1, 2, 3}, request.body());
    }

    @Test
    void keepsThePathInTheAddress() throws IOException, InterruptedException {
        send("/scry/");

        assertEquals("/scry/connector/maps/overworld/chunks", requests.getFirst().path());
    }

    @Test
    void doesNotWaitForTheRestOfTheReply() {
        stalls = true;

        assertTimeoutPreemptively(Duration.ofSeconds(10), () -> send(""));
    }

    @Test
    void failsIfTheServiceDoesNotAcceptThem() {
        status = 500;

        assertThrows(IOException.class, () -> send(""));
    }

    @Test
    void failsIfTheServiceIsNotThere() {
        service.stop(0);

        assertThrows(IOException.class, () -> send(""));
    }

    private void send(String path) throws IOException, InterruptedException {
        final var address = URI.create("http://127.0.0.1:" + service.getAddress().getPort() + path);
        try (final var client = new ServiceClient(address, "secret")) {
            client.sendChunks("overworld", new byte[]{1, 2, 3});
        }
    }

    private void reply(HttpExchange exchange) throws IOException {
        requests.add(new Request(
            exchange.getRequestMethod(),
            exchange.getRequestURI().getPath(),
            exchange.getRequestHeaders().getFirst("Authorization"),
            exchange.getRequestBody().readAllBytes()
        ));
        if (stalls) {
            // Says that there are 10 bytes to come, but only sends one
            exchange.sendResponseHeaders(status, 10);
            exchange.getResponseBody().write(0);
            exchange.getResponseBody().flush();
            return;
        }
        exchange.sendResponseHeaders(status, -1);
        exchange.close();
    }
}
