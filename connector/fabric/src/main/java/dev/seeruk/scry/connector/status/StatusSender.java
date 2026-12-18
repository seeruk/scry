package dev.seeruk.scry.connector.status;

import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.ServiceClient;
import net.minecraft.server.MinecraftServer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.time.Duration;
import java.util.Optional;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Sends the service the server's status. It must only be used on the server's main thread, and
 * sends on another.
 */
public final class StatusSender {
    private static final Logger LOGGER = LoggerFactory.getLogger(StatusSender.class);
    // How long the server waits for the last status to be sent as it stops
    private static final Duration LAST_SEND_WAIT = Duration.ofSeconds(2);

    private final ServiceClient service;
    private final ConnectorConfig config;
    private final Optional<HiddenPlayers> hidden;
    private final ExecutorService background = Executors.newSingleThreadExecutor(
        Thread.ofPlatform().name("Scry status").daemon().factory()
    );
    // Whether a status is being sent, so the next isn't read until it has been
    private final AtomicBoolean sending = new AtomicBoolean();
    // When the service asked for nothing more to be sent until, from System.nanoTime()
    private volatile long waitUntil = System.nanoTime();
    // Only used on the thread that sends
    private boolean failing;
    private boolean toldTooSoon;

    /**
     * @param service Where to send the status.
     * @param config Which maps there are, and what's sent about players.
     * @param hidden The players that ops have hidden, which is empty if who's hidden couldn't be
     *     read, so no players are sent.
     */
    public StatusSender(ServiceClient service, ConnectorConfig config, Optional<HiddenPlayers> hidden) {
        this.service = service;
        this.config = config;
        this.hidden = hidden;
    }

    /**
     * Sends the server's status, unless the last is still being sent, or the service asked to wait.
     */
    public void sendIfReady(MinecraftServer server) {
        if (System.nanoTime() - waitUntil < 0 || !sending.compareAndSet(false, true)) {
            return;
        }
        final var status = Status.read(server, config, hidden);
        background.execute(() -> send(status));
    }

    private void send(Status status) {
        try {
            final var wait = service.sendStatus(status.toJson());
            wait.ifPresent(this::waitBeforeSending);
            if (failing && wait.isEmpty()) {
                LOGGER.info("Sending the server's status to the service again");
            }
            failing = false;
        } catch (IOException e) {
            warnOnceFailing(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            sending.set(false);
        }
    }

    private void waitBeforeSending(Duration wait) {
        waitUntil = System.nanoTime() + wait.toNanos();
        if (!toldTooSoon) {
            LOGGER.warn("The service asked for the server's status less often, so it's waiting {} seconds. "
                + "Check seconds_between_sends in config/scry/config.yml", wait.toSeconds());
            toldTooSoon = true;
        }
    }

    // It's sent every second, so a service that's down would fill the log
    private void warnOnceFailing(IOException e) {
        if (!failing) {
            LOGGER.warn(
                "Couldn't send the server's status to the service, so trying again each time: {}", e.toString()
            );
        }
        failing = true;
    }

    /**
     * Tells the service that the server's stopping, waiting a moment for that to be sent, then
     * stops sending.
     */
    public void stop() {
        background.execute(() -> send(Status.stopping()));
        background.shutdown();
        try {
            if (!background.awaitTermination(LAST_SEND_WAIT.toMillis(), TimeUnit.MILLISECONDS)) {
                background.shutdownNow();
            }
        } catch (InterruptedException e) {
            background.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }
}
