package dev.seeruk.scry.connector.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.time.Duration;

/**
 * Utilities for trying requests to the service again when it can't be reached.
 */
public final class Retries {
    private static final Logger LOGGER = LoggerFactory.getLogger(Retries.class);
    private static final Duration FIRST_RETRY = Duration.ofSeconds(1);
    private static final Duration LONGEST_RETRY = Duration.ofMinutes(1);

    private Retries() {}

    /**
     * Something to send to the service.
     */
    @FunctionalInterface
    public interface Sending {
        void send() throws IOException, InterruptedException;
    }

    /**
     * Something to get from the service.
     */
    @FunctionalInterface
    interface Getting<T> {
        T get() throws IOException, InterruptedException;
    }

    /**
     * Keeps sending something until the service accepts it, waiting longer between each try, up to
     * a minute.
     *
     * @param what What's being sent, for the log.
     * @param sending Sends it.
     */
    public static void sendUntilAccepted(String what, Sending sending) throws InterruptedException {
        untilDone("send " + what + " to the service", () -> {
            sending.send();
            return null;
        });
    }

    /**
     * Keeps asking the service for something until it replies, waiting longer between each try, up
     * to a minute.
     *
     * @param what What's being asked for, for the log.
     * @param getting Gets it.
     * @return What the service replied with.
     */
    static <T> T getUntilReplied(String what, Getting<T> getting) throws InterruptedException {
        return untilDone("get " + what + " from the service", getting);
    }

    // In the log, what's being done is called action
    private static <T> T untilDone(String action, Getting<T> doing) throws InterruptedException {
        var retry = FIRST_RETRY;
        while (true) {
            try {
                return doing.get();
            } catch (IOException e) {
                // An exception's message can be empty, so its type has to be logged too
                LOGGER.warn("Couldn't {}, so trying again in {}s: {}", action, retry.toSeconds(), e.toString());
            }
            Thread.sleep(retry);
            retry = nextRetry(retry);
        }
    }

    private static Duration nextRetry(Duration retry) {
        final var doubled = retry.multipliedBy(2);
        return doubled.compareTo(LONGEST_RETRY) < 0 ? doubled : LONGEST_RETRY;
    }
}
