package dev.seeruk.scry.connector.service;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class ServiceClientTest {
    private record Request(String method, String path, String key, byte[] body) {}

    private final List<Request> requests = new ArrayList<>();
    private int status = 200;
    private int headStatus = 200;
    private String etag = "";
    private boolean stalls;
    private String retryAfter;
    private String text = "";
    private int formatsStatus = 200;
    private String formats = "{\"maps\":1,\"chunks\":1,\"asset_pack\":1,\"biomes\":1,\"status\":1,\"layers\":1}";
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
        assertEquals("/connector/worlds/one/maps/overworld/chunks", request.path());
        assertEquals("Bearer secret", request.key());
        assertArrayEquals(new byte[]{1, 2, 3}, request.body());
    }

    @Test
    void sendsBiomes() throws IOException, InterruptedException {
        try (final var client = client("")) {
            client.sendBiomes("{}");
        }

        final var request = requests.getFirst();
        assertEquals("PUT", request.method());
        assertEquals("/connector/worlds/one/biomes", request.path());
        assertArrayEquals("{}".getBytes(), request.body());
    }

    @Test
    void sendsAnAssetPackOnlyIfItIsNew(@TempDir Path folder) throws IOException, InterruptedException {
        final var pack = Files.writeString(folder.resolve("pack.zip"), "pack");
        // The SHA-256 of "pack", from shasum
        final var hash = "4862f447f2c7f272fa2f4aaf89dadb3b1ac09105bd5864f8d1a0c9452bb0a226";

        try (final var client = client("")) {
            etag = "\"another\"";
            assertTrue(client.sendAssetPackIfNew(pack));
            assertEquals(List.of("HEAD", "PUT"), requests.stream().map(Request::method).toList());
            assertArrayEquals("pack".getBytes(), requests.getLast().body());

            requests.clear();
            etag = "\"" + hash + "\"";
            assertFalse(client.sendAssetPackIfNew(pack));
            assertEquals(List.of("HEAD"), requests.stream().map(Request::method).toList());
        }
    }

    @Test
    void sendsAnAssetPackIfTheServiceHasNone(@TempDir Path folder) throws IOException, InterruptedException {
        final var pack = Files.writeString(folder.resolve("pack.zip"), "pack");
        headStatus = 404;

        try (final var client = client("")) {
            assertTrue(client.sendAssetPackIfNew(pack));
        }
    }

    @Test
    void keepsThePathInTheAddress() throws IOException, InterruptedException {
        send("/scry/");

        assertEquals("/scry/connector/worlds/one/maps/overworld/chunks", requests.getFirst().path());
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
    void sendsTheStatus() throws IOException, InterruptedException {
        status = 204;
        try (final var client = client("")) {
            assertEquals(Optional.empty(), client.sendStatus("{}"));
        }

        final var request = requests.getFirst();
        assertEquals("PUT", request.method());
        assertEquals("/connector/worlds/one/status", request.path());
        assertArrayEquals("{}".getBytes(), request.body());
    }

    @Test
    void givesHowLongToWaitIfTheStatusCameTooSoon() throws IOException, InterruptedException {
        status = 429;
        retryAfter = "5";
        try (final var client = client("")) {
            assertEquals(Optional.of(Duration.ofSeconds(5)), client.sendStatus("{}"));
        }
    }

    @Test
    void waitsASecondIfTheServiceDoesNotSayHowLong() throws IOException, InterruptedException {
        status = 429;
        try (final var client = client("")) {
            assertEquals(Optional.of(Duration.ofSeconds(1)), client.sendStatus("{}"));
        }
    }

    @Test
    void sendsTheLayersAndGivesHowLongToWaitIfTheyCameTooSoon() throws IOException, InterruptedException {
        status = 429;
        retryAfter = "2";
        try (final var client = client("")) {
            assertEquals(Optional.of(Duration.ofSeconds(2)), client.sendLayers("{}"));
        }

        final var request = requests.getFirst();
        assertEquals("PUT", request.method());
        assertEquals("/connector/worlds/one/layers", request.path());
        assertArrayEquals("{}".getBytes(), request.body());
    }

    @Test
    void failsIfTheServiceIsNotThere() throws IOException, InterruptedException {
        try (final var client = client("")) {
            client.sendChunks("overworld", new byte[]{1, 2, 3});
            service.stop(0);

            assertThrows(IOException.class, () -> client.sendChunks("overworld", new byte[]{1, 2, 3}));
        }
    }

    @Test
    void failsWithWhatTheServiceSaysIfItDoesNotReadTheFormat() {
        status = 415;
        text = "This service reads chunks up to version 1\n";

        final var failure = assertThrows(IOException.class, () -> send(""));
        assertEquals("This service reads chunks up to version 1", failure.getMessage());
    }

    @Test
    void failsWithAReasonIfTheServiceDoesNotSayWhyItDoesNotReadTheFormat() {
        status = 415;

        final var failure = assertThrows(IOException.class, () -> send(""));
        assertEquals("it doesn't read the format it was sent", failure.getMessage());
    }

    @Test
    void sendsNothingIfTheServiceDoesNotReadItsFormats() throws InterruptedException {
        formats = "{\"maps\":1,\"chunks\":0,\"asset_pack\":1,\"biomes\":1,\"status\":1,\"layers\":1}";

        assertSendsNothing();
    }

    @Test
    void sendsNothingIfTheServiceDoesNotSayWhichFormatsItReads() throws InterruptedException {
        formatsStatus = 404;

        assertSendsNothing();
    }

    // Sending waits for good, so it's interrupted after a moment
    private void assertSendsNothing() throws InterruptedException {
        final var sending = Thread.ofVirtual().start(() -> {
            try {
                send("");
            } catch (IOException | InterruptedException e) {
                // It's been stopped
            }
        });
        sending.join(Duration.ofMillis(500));
        assertTrue(sending.isAlive());
        sending.interrupt();
        sending.join();

        assertEquals(List.of(), requests);
    }

    private void send(String path) throws IOException, InterruptedException {
        try (final var client = client(path)) {
            client.sendChunks("overworld", new byte[]{1, 2, 3});
        }
    }

    private ServiceClient client(String path) {
        final var address = URI.create("http://127.0.0.1:" + service.getAddress().getPort() + path);
        final var client = new ServiceClient(address, "one", "secret");
        client.start();
        return client;
    }

    // Requests for the formats that the service reads aren't kept, as every client sends one
    private void reply(HttpExchange exchange) throws IOException {
        if (exchange.getRequestURI().getPath().endsWith("/connector/formats")) {
            final var body = formats.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(formatsStatus, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
            return;
        }
        requests.add(new Request(
            exchange.getRequestMethod(),
            exchange.getRequestURI().getPath(),
            exchange.getRequestHeaders().getFirst("Authorization"),
            exchange.getRequestBody().readAllBytes()
        ));
        if (exchange.getRequestMethod().equals("HEAD")) {
            exchange.getResponseHeaders().set("ETag", etag);
            exchange.sendResponseHeaders(headStatus, -1);
            exchange.close();
            return;
        }
        if (stalls) {
            // Says that there are 10 bytes to come, but only sends one
            exchange.sendResponseHeaders(status, 10);
            exchange.getResponseBody().write(0);
            exchange.getResponseBody().flush();
            return;
        }
        if (retryAfter != null) {
            exchange.getResponseHeaders().set("Retry-After", retryAfter);
        }
        final var body = text.getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(status, body.length == 0 ? -1 : body.length);
        exchange.getResponseBody().write(body);
        exchange.close();
    }
}
