package dev.seeruk.scry.connector.service;

import java.io.IOException;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Optional;

/**
 * Sends what's on the maps to the service, and what they're drawn with.
 */
public final class ServiceClient implements AutoCloseable {
    private static final Duration TIMEOUT = Duration.ofSeconds(30);
    // An asset pack with big textures takes a while on a slow connection
    private static final Duration ASSET_PACK_TIMEOUT = Duration.ofMinutes(10);

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
    private final URI address;
    private final String world;
    private final String key;

    /**
     * @param address The service's address.
     * @param world The ID of the world that everything's sent for.
     * @param key The secret that the service knows the world's connector by.
     */
    public ServiceClient(URI address, String world, String key) {
        this.address = address;
        this.world = world;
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
        checkAccepted(send(request("/maps/" + map + "/chunks")
            .header("Content-Type", "application/octet-stream")
            .header("Content-Encoding", "gzip")
            .POST(HttpRequest.BodyPublishers.ofByteArray(message))));
    }

    /**
     * Sends the list of maps, replacing what the service already has.
     *
     * @param maps The maps, as JSON.
     * @throws IOException if the service can't be reached, or doesn't accept them
     */
    public void sendMaps(String maps) throws IOException, InterruptedException {
        checkAccepted(send(request("/maps")
            .header("Content-Type", "application/json")
            .PUT(HttpRequest.BodyPublishers.ofString(maps))));
    }

    /**
     * Sends the server's status, replacing what the service already has.
     *
     * @param status The status, as JSON.
     * @return How long the service asked to wait before sending another, if this one came too soon.
     * @throws IOException if the service can't be reached, or doesn't accept it
     */
    public Optional<Duration> sendStatus(String status) throws IOException, InterruptedException {
        final var response = send(request("/status")
            .header("Content-Type", "application/json")
            .PUT(HttpRequest.BodyPublishers.ofString(status)));
        if (response.statusCode() == 429) {
            return Optional.of(retryAfter(response));
        }
        checkAccepted(response);
        return Optional.empty();
    }

    // A second, unless the service says to wait longer, up to a minute
    private static Duration retryAfter(HttpResponse<?> response) {
        final var seconds = response.headers().firstValue("Retry-After")
            .filter(value -> value.matches("\\d{1,9}"))
            .map(Long::parseLong)
            .orElse(1L);
        return Duration.ofSeconds(Math.clamp(seconds, 1, 60));
    }

    /**
     * Sends how the server's biomes look, replacing what the service already has.
     *
     * @param biomes The biomes, as JSON.
     * @throws IOException if the service can't be reached, or doesn't accept them
     */
    public void sendBiomes(String biomes) throws IOException, InterruptedException {
        checkAccepted(send(request("/biomes")
            .header("Content-Type", "application/json")
            .PUT(HttpRequest.BodyPublishers.ofString(biomes))));
    }

    /**
     * Sends an asset pack, unless it's the one that the service already has.
     *
     * @return Whether it was sent.
     * @throws IOException if the service can't be reached, or doesn't accept it
     */
    public boolean sendAssetPackIfNew(Path pack) throws IOException, InterruptedException {
        if (hasAssetPack(sha256(pack))) {
            return false;
        }

        checkAccepted(send(request("/asset-pack")
            .timeout(ASSET_PACK_TIMEOUT)
            .header("Content-Type", "application/zip")
            .PUT(HttpRequest.BodyPublishers.ofFile(pack))));
        return true;
    }

    private boolean hasAssetPack(String hash) throws IOException, InterruptedException {
        final var response = send(request("/asset-pack").HEAD());
        if (response.statusCode() == 404) {
            return false;
        }
        checkAccepted(response);
        // Proxies can add to an ETag, e.g. to say that they've compressed the reply
        return response.headers().firstValue("ETag").orElse("").contains(hash);
    }

    private static String sha256(Path file) throws IOException {
        try {
            final var hash = MessageDigest.getInstance("SHA-256");
            try (final var out = new DigestOutputStream(OutputStream.nullOutputStream(), hash)) {
                Files.copy(file, out);
            }
            return HexFormat.of().formatHex(hash.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError("Every version of Java has SHA-256", e);
        }
    }

    // Requests a path under the world's address
    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(resolve("/connector/worlds/" + world + path))
            .timeout(TIMEOUT)
            .header("Authorization", "Bearer " + key);
    }

    // Closes the reply without reading it, as the timeout doesn't cover one that never ends
    private HttpResponse<?> send(HttpRequest.Builder request) throws IOException, InterruptedException {
        final var response = http.send(request.build(), HttpResponse.BodyHandlers.ofInputStream());
        response.body().close();
        return response;
    }

    private static void checkAccepted(HttpResponse<?> response) throws IOException {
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
            case 401, 403 -> "it didn't accept the world and key in the connector's config, or the world is archived";
            case 404 -> "it's too old for this version of the connector, or its address is wrong";
            case 415 -> "it's too old for this version of the connector";
            default -> "it replied with status " + status;
        };
    }

    @Override
    public void close() {
        http.shutdownNow();
    }
}
