package dev.seeruk.scry.connector.service;

import com.google.gson.Gson;
import com.google.gson.JsonParseException;
import com.google.gson.reflect.TypeToken;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Sends what's on the maps to the service, and what they're drawn with, once it's known that the
 * service reads their formats.
 */
public final class ServiceClient implements AutoCloseable {
    private static final Logger LOGGER = LoggerFactory.getLogger(ServiceClient.class);
    private static final Duration TIMEOUT = Duration.ofSeconds(30);
    // An asset pack with big textures takes a while on a slow connection
    private static final Duration ASSET_PACK_TIMEOUT = Duration.ofMinutes(10);
    private static final Gson GSON = new Gson();
    private static final TypeToken<Map<String, Integer>> FORMATS = new TypeToken<>() {};

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
    private final URI address;
    private final String world;
    private final String key;
    // Only opened once the service is known to read every format that the connector sends
    private final CountDownLatch formatsRead = new CountDownLatch(1);
    private final Thread formatCheck = Thread.ofPlatform()
        .name("Scry format check")
        .daemon()
        .unstarted(this::checkFormats);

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
     * Starts checking, in the background, that the service reads every format that the connector
     * sends, trying again until it can be reached. Nothing else is sent until it's been checked, and
     * if the service is too old for them, nothing's sent at all. This can only be done once.
     */
    public void start() {
        formatCheck.start();
    }

    private void checkFormats() {
        final Optional<Map<String, Integer>> newest;
        try {
            newest = Retries.getUntilReplied("which formats it reads", this::newestFormats);
        } catch (InterruptedException e) {
            // It's been closed
            return;
        }
        if (newest.isEmpty()) {
            LOGGER.error("The service doesn't say which formats it reads, so it's too old for this version of the "
                + "connector, or the address in config/scry/config.yml is wrong. Nothing is sent to it until that's "
                + "fixed, and the server's restarted");
            return;
        }
        final var tooNew = Formats.tooNew(newest.get());
        if (!tooNew.isEmpty()) {
            LOGGER.error("The service is too old for this version of the connector, as it only reads older versions "
                + "of these formats: {}. Nothing is sent to it until it's updated, and the server's restarted",
                String.join(", ", tooNew));
            return;
        }
        formatsRead.countDown();
    }

    // The newest version of each format that the service reads, or nothing if it's too old to say
    private Optional<Map<String, Integer>> newestFormats() throws IOException, InterruptedException {
        final var listed = reply(HttpRequest.newBuilder(resolve("/connector/formats")).timeout(TIMEOUT), true);
        if (listed.status() == 404) {
            return Optional.empty();
        }
        checkAccepted(listed);
        final Map<String, Integer> formats;
        try {
            formats = GSON.fromJson(listed.text(), FORMATS);
        } catch (JsonParseException e) {
            throw new IOException("it replied with something that isn't a list of formats", e);
        }
        if (formats == null || formats.containsValue(null)) {
            throw new IOException("it replied with something that isn't a list of formats");
        }
        return Optional.of(formats);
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
        final var reply = send(request("/status")
            .header("Content-Type", "application/json")
            .PUT(HttpRequest.BodyPublishers.ofString(status)));
        if (reply.status() == 429) {
            return Optional.of(retryAfter(reply));
        }
        checkAccepted(reply);
        return Optional.empty();
    }

    /**
     * Sends the layers that other mods put on maps, replacing all of what the service already has.
     *
     * @param layers The layers, as JSON.
     * @return How long the service asked to wait before sending more, if these came too soon.
     * @throws IOException if the service can't be reached, or doesn't accept them
     */
    public Optional<Duration> sendLayers(String layers) throws IOException, InterruptedException {
        final var reply = send(request("/layers")
            .header("Content-Type", "application/json")
            .PUT(HttpRequest.BodyPublishers.ofString(layers)));
        if (reply.status() == 429) {
            return Optional.of(retryAfter(reply));
        }
        checkAccepted(reply);
        return Optional.empty();
    }

    // A second, unless the service says to wait longer, up to a minute
    private static Duration retryAfter(Reply reply) {
        final var seconds = reply.headers().firstValue("Retry-After")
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
        final var reply = send(request("/asset-pack").HEAD());
        if (reply.status() == 404) {
            return false;
        }
        checkAccepted(reply);
        // Proxies can add to an ETag, e.g. to say that they've compressed the reply
        return reply.headers().firstValue("ETag").orElse("").contains(hash);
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

    // Waits until the service is known to read what's sent, then sends it
    private Reply send(HttpRequest.Builder request) throws IOException, InterruptedException {
        formatsRead.await();
        return reply(request, false);
    }

    // A reply from the service, with its text if it was read
    private record Reply(int status, HttpHeaders headers, String text) {}

    // Sends a request, giving up on the reply if it doesn't end in time. Its text is only read if
    // it's wanted, or if it says why the request was refused, as a reply that never ends can't be
    // read.
    private Reply reply(HttpRequest.Builder builder, boolean textWanted) throws IOException, InterruptedException {
        final var request = builder.build();
        final var replying = http.sendAsync(request, info -> bodySubscriber(readsText(textWanted, info.statusCode())));
        // The request's timeout only lasts until the reply starts, so its text gets as long again
        final var wait = request.timeout().orElse(TIMEOUT).plus(TIMEOUT);
        final HttpResponse<InputStream> response;
        try {
            response = replying.get(wait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (ExecutionException e) {
            throw e.getCause() instanceof IOException cause ? cause : new IOException(e.getCause());
        } catch (TimeoutException e) {
            throw new HttpTimeoutException("its reply didn't end in time");
        } finally {
            replying.cancel(true);
        }

        // Only closed once the reply's been given, as closing a reply that isn't read cancels it,
        // which can fail it before then
        try (final var body = response.body()) {
            final var text = readsText(textWanted, response.statusCode())
                ? new String(body.readAllBytes(), StandardCharsets.UTF_8)
                : "";
            return new Reply(response.statusCode(), response.headers(), text);
        }
    }

    private static boolean readsText(boolean wanted, int status) {
        return wanted || status == 415;
    }

    // A reply whose text is read is only given once it's all been read, so reading it then doesn't
    // wait. One that isn't read is given as soon as it starts.
    private static HttpResponse.BodySubscriber<InputStream> bodySubscriber(boolean readsText) {
        if (!readsText) {
            return HttpResponse.BodySubscribers.ofInputStream();
        }
        return HttpResponse.BodySubscribers.mapping(
            HttpResponse.BodySubscribers.ofByteArray(), ByteArrayInputStream::new
        );
    }

    private static void checkAccepted(Reply reply) throws IOException {
        if (reply.status() / 100 != 2) {
            throw new IOException(reason(reply));
        }
    }

    // The address can have a path of its own, if the service is behind a proxy
    private URI resolve(String path) {
        return URI.create(address.toString().replaceAll("/+$", "") + path);
    }

    private static String reason(Reply reply) {
        return switch (reply.status()) {
            case 401, 403 -> "it didn't accept the world and key in the connector's config, or the world is archived";
            case 404 -> "its address is wrong";
            // The service says which format it doesn't read, though a proxy may not
            case 415 -> reply.text().isBlank() ? "it doesn't read the format it was sent" : reply.text().strip();
            default -> "it replied with status " + reply.status();
        };
    }

    /**
     * Stops checking the service's formats, and stops anything that's being sent.
     */
    @Override
    public void close() {
        formatCheck.interrupt();
        http.shutdownNow();
    }
}
