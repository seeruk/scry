package dev.seeruk.scry.connector.service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Sends what's on the maps to the service.
 */
public final class ServiceClient implements AutoCloseable {
    private static final Duration TIMEOUT = Duration.ofSeconds(30);

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
    private final URI address;
    private final String key;

    /**
     * @param address The service's address.
     * @param key The secret that the service knows the connector by.
     */
    public ServiceClient(URI address, String key) {
        this.address = address;
        this.key = key;
    }

    /**
     * Sends some of a map's chunks, replacing any that the service already has.
     *
     * @param map The map's ID, e.g. {@code overworld}.
     * @param message The chunks, from {@link ChunkMessage#write}.
     * @throws IOException if the service can't be reached, or doesn't accept them
     */
    public void sendChunks(String map, byte[] message) throws IOException, InterruptedException {
        final var request = HttpRequest.newBuilder(resolve("/connector/maps/" + map + "/chunks"))
            .timeout(TIMEOUT)
            .header("Authorization", "Bearer " + key)
            .header("Content-Type", "application/octet-stream")
            .header("Content-Encoding", "gzip")
            .POST(HttpRequest.BodyPublishers.ofByteArray(message))
            .build();

        // Closes the reply without reading it, as the timeout doesn't cover one that never ends
        final var response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
        response.body().close();
        if (response.statusCode() / 100 != 2) {
            throw new IOException(reason(response.statusCode()));
        }
    }

    // The address can have a path of its own, if the service is behind a proxy
    private URI resolve(String path) {
        return URI.create(address.toString().replaceAll("/+$", "") + path);
    }

    private static String reason(int status) {
        return switch (status) {
            case 401, 403 -> "it didn't accept the key in the connector's config";
            case 415 -> "it's too old for this version of the connector";
            default -> "it replied with status " + status;
        };
    }

    @Override
    public void close() {
        http.shutdownNow();
    }
}
