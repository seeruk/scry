package dev.seeruk.scry.connector.clocks;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.seeruk.scry.connector.service.ServiceClient;
import net.minecraft.core.registries.Registries;
import net.minecraft.server.MinecraftServer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tells the service the time on each of the server's clocks, when it isn't where the service would
 * expect from what it was sent before, and at least once a minute. It must only be used on the
 * server's main thread, and sends on another.
 */
public final class ClockWatch {
    private static final Logger LOGGER = LoggerFactory.getLogger(ClockWatch.class);
    // How far a clock can be from where it's expected, in its ticks, before it's sent again
    private static final double MOST_TICKS_OUT = 20;
    // The service only keeps the times in memory, so they're sent again in case it's restarted
    private static final Duration LONGEST_UNSENT = Duration.ofMinutes(1);

    private final ServiceClient service;
    private final ExecutorService background = Executors.newSingleThreadExecutor(
        Thread.ofPlatform().name("Scry clocks").daemon().factory()
    );
    private List<ClockTime> sent = List.of();
    private long sentAt;

    /**
     * A clock's time.
     *
     * @param id The clock's ID, e.g. {@code minecraft:overworld}.
     * @param ticks How many ticks it's been going for.
     * @param ticksPerSecond How fast it's going, which is 0 when it's stopped.
     */
    private record ClockTime(String id, double ticks, double ticksPerSecond) {
    }

    /**
     * @param service Where to send the times.
     */
    public ClockWatch(ServiceClient service) {
        this.service = service;
    }

    /**
     * Sends the times on the server's clocks, if any isn't where it's expected, or it's been a
     * minute since they were sent.
     */
    public void sendIfDue(MinecraftServer server) {
        final var now = System.nanoTime();
        final var times = read(server);
        if (!isDue(times, now)) {
            return;
        }

        sent = times;
        sentAt = now;
        final var json = toJson(times);
        background.execute(() -> send(json));
    }

    private static List<ClockTime> read(MinecraftServer server) {
        final var pace = server.tickRateManager();
        final var ticksPerSecond = pace.runsNormally() ? pace.tickrate() : 0;
        return server.registryAccess().lookupOrThrow(Registries.WORLD_CLOCK).listElements()
            .map(clock -> {
                // Its rate is 0 if it's stopped, whether it's paused or time isn't set to go on
                final var state = server.clockManager().getInstance(clock).packNetworkState(server);
                final var ticks = state.totalTicks() + (double) state.partialTick();
                return new ClockTime(clock.key().identifier().toString(), ticks, state.rate() * ticksPerSecond);
            })
            .toList();
    }

    private boolean isDue(List<ClockTime> times, long now) {
        final var elapsed = Duration.ofNanos(now - sentAt);
        if (sent.size() != times.size() || elapsed.compareTo(LONGEST_UNSENT) >= 0) {
            return true;
        }
        final var seconds = elapsed.toNanos() / 1e9;
        for (var i = 0; i < times.size(); i++) {
            final var before = sent.get(i);
            final var time = times.get(i);
            final var expected = before.ticks() + before.ticksPerSecond() * seconds;
            if (!time.id().equals(before.id()) || time.ticksPerSecond() != before.ticksPerSecond()
                || Math.abs(time.ticks() - expected) > MOST_TICKS_OUT) {
                return true;
            }
        }
        return false;
    }

    private static String toJson(List<ClockTime> times) {
        final var clocks = new JsonArray();
        for (final var time : times) {
            final var clock = new JsonObject();
            clock.addProperty("id", time.id());
            clock.addProperty("ticks", time.ticks());
            clock.addProperty("ticks_per_second", time.ticksPerSecond());
            clocks.add(clock);
        }
        final var json = new JsonObject();
        json.add("clocks", clocks);
        return json.toString();
    }

    private void send(String clocks) {
        try {
            service.sendClocks(clocks);
        } catch (IOException e) {
            // They're sent again within a minute anyway
            LOGGER.warn(
                "Couldn't send the clocks' times to the service, so trying again in a minute: {}", e.toString()
            );
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /**
     * Stops sending, without waiting for what's being sent.
     */
    public void stop() {
        background.shutdownNow();
    }
}
