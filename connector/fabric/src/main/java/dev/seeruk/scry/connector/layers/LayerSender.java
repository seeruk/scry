package dev.seeruk.scry.connector.layers;

import dev.seeruk.scry.api.internal.LayerStore;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.Retries;
import dev.seeruk.scry.connector.service.ServiceClient;

import java.io.IOException;
import java.time.Duration;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;

/**
 * Sends the service every layer that other mods have set, whenever they change, at most once a
 * second. It sends on a thread of its own, and can be told of changes from any thread.
 */
public final class LayerSender {
    private static final Duration BETWEEN_SENDS = Duration.ofSeconds(1);

    private final ServiceClient service;
    private final Set<String> mappedDimensions;
    private final Set<String> hidden;
    private final ExecutorService background = Executors.newSingleThreadExecutor(
        Thread.ofPlatform().name("Scry layers").daemon().factory()
    );
    // Whether a send is waiting to start, so changes until then are sent together
    private final AtomicBoolean queued = new AtomicBoolean();
    private volatile Runnable stopListening = () -> {};
    // When the last send started, from System.nanoTime(), only used on the thread that sends
    private long sentAt = System.nanoTime() - BETWEEN_SENDS.toNanos();

    /**
     * @param service Where to send the layers.
     * @param config Which dimensions have maps, and which layers are hidden.
     */
    public LayerSender(ServiceClient service, ConnectorConfig config) {
        this.service = service;
        this.mappedDimensions = config.maps().stream()
            .map(map -> map.dimension().toString())
            .collect(Collectors.toUnmodifiableSet());
        this.hidden = Set.copyOf(config.layers().hidden());
    }

    /**
     * Sends the layers that mods have set so far, once the service is known to read them, then
     * sends them again whenever they change.
     */
    public void start() {
        stopListening = LayerStore.listen(this::sendSoon);
        sendSoon();
    }

    // Queues a send of the newest layers, unless one's already waiting to start. It runs on the
    // thread of the mod that changed them, so it mustn't throw.
    private void sendSoon() {
        if (!queued.compareAndSet(false, true)) {
            return;
        }
        try {
            background.execute(this::sendNewest);
        } catch (RejectedExecutionException e) {
            // A mod changed them as sending stopped, so there's nothing to do
        }
    }

    private void sendNewest() {
        try {
            Thread.sleep(Duration.ofNanos(Math.max(0, sentAt + BETWEEN_SENDS.toNanos() - System.nanoTime())));
            Retries.sendUntilAccepted("the layers", this::sendUntilNotTooSoon);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    // Sends the newest layers, then again for as long as the service asks to wait, as they may have
    // changed while it was waiting
    private void sendUntilNotTooSoon() throws IOException, InterruptedException {
        while (true) {
            queued.set(false);
            final var message = LayerMessage.write(LayerStore.all(), mappedDimensions, hidden);
            sentAt = System.nanoTime();
            final var wait = service.sendLayers(message);
            if (wait.isEmpty()) {
                return;
            }
            Thread.sleep(wait.get());
        }
    }

    /**
     * Stops sending, including anything that's being sent.
     */
    public void stop() {
        stopListening.run();
        background.shutdownNow();
    }
}
