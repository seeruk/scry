package dev.seeruk.scry.connector.sending;

import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.FakeService;
import dev.seeruk.scry.connector.world.MapKind;
import dev.seeruk.scry.connector.world.TileReader;
import dev.seeruk.scry.connector.world.Workspace;
import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.core.BlockPos;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

public class ChangeSenderGameTest {
    private static final Logger LOGGER = LoggerFactory.getLogger(ChangeSenderGameTest.class);
    private static final ConnectorConfig.Changes CONFIG = new ConnectorConfig.Changes(
        Duration.ofMillis(1), Duration.ofMillis(1), 4
    );
    // Sends are spread out up to 20 times as the server gets busy, which it can be with other tests,
    // and the first read of a tile loads its chunks, so how long a send takes varies a lot
    private static final Duration WAIT_FOR_NO_SEND = Duration.ofMillis(500);
    private static final Duration WAIT_FOR_SEND = Duration.ofSeconds(10);
    // Far longer than the sends take, even when the server's busy
    private static final Duration TIME_LIMIT = Duration.ofMinutes(1);

    // Game tests' ticks go as fast as they can, so it has lots of them, and limits the sends in
    // time instead. It sends what's changed once, then nothing when the chunk's said to have
    // changed again but looks the same, then the chunk again once it really changes.
    @GameTest(maxTicks = 10_000_000)
    public void sendsChunksOnlyWhenTheyLookDifferent(GameTestHelper helper) throws IOException {
        final var level = helper.getLevel();
        // Far from the other tests, and from where any of them read, so nothing else changes the tile
        // or loads its chunks
        final var pos = helper.absolutePos(new BlockPos(-9000, 1, -9000));
        final var chunk = ChunkPos.pack(pos);

        final var requests = new AtomicInteger();
        final var service = FakeService.create();
        service.createContext("/connector/worlds/one/maps/changes/chunks", exchange -> {
            exchange.getRequestBody().readAllBytes();
            requests.incrementAndGet();
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
        });
        service.start();

        final var client = FakeService.client(service);
        final var changed = new ChangedChunks();
        final var caughtUp = Files.createTempFile("scry-changes", ".json");
        final var sender = new ChangeSender(level.getServer(), client, changed, CONFIG, caughtUp);
        final var reader = new TileReader(level, MapKind.SURFACE, Optional.empty(), new Workspace(), true);
        sender.add(new SentMap("changes", level, reader));

        // Changes happen in loaded chunks, and this one would otherwise be unloaded between steps
        final var chunkPos = ChunkPos.containing(pos);
        level.setChunkForced(chunkPos.x(), chunkPos.z(), true);

        final var sending = new AtomicReference<Thread>();
        final var counts = CompletableFuture.supplyAsync(() -> {
            sending.set(Thread.currentThread());
            try {
                setBlock(level, pos, Blocks.STONE);
                addChanged(level, changed, chunk);
                final var first = sendUntil(sender, requests, 1);

                addChanged(level, changed, chunk);
                sender.sendDuring(WAIT_FOR_NO_SEND);
                final var same = requests.get();

                setBlock(level, pos, Blocks.SPONGE);
                addChanged(level, changed, chunk);
                return List.of(first, same, sendUntil(sender, requests, same + 1));
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }).orTimeout(TIME_LIMIT.toMillis(), TimeUnit.MILLISECONDS).whenComplete((_, e) -> {
            if (e instanceof TimeoutException) {
                logStuck(sending.get());
            }
        });

        // In a sequence, as a step that fails fails the test there and then, where `succeedWhen`
        // would keep trying it until the test's out of ticks. It's tidied up first, so a failure
        // leaves nothing running.
        helper.startSequence()
            .thenWaitUntil(() -> helper.assertTrue(counts.isDone(), "Still sending"))
            .thenExecute(() -> {
                level.setChunkForced(chunkPos.x(), chunkPos.z(), false);
                client.close();
                service.stop(0);
                try {
                    Files.deleteIfExists(caughtUp);
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
            })
            .thenExecute(() -> {
                helper.assertFalse(counts.isCompletedExceptionally(), "The sends failed, or ran out of time");
                helper.assertValueEqual(counts.join(), List.of(1, 1, 2), "requests after each change");
            })
            .thenSucceed();
    }

    // Logs where the thread that sends was when it ran out of time, as it's likely stuck there
    private static void logStuck(Thread thread) {
        if (thread == null) {
            LOGGER.error("The sends ran out of time before they started, as no thread was free for them");
            return;
        }
        final var where = new IllegalStateException("Stuck after " + TIME_LIMIT.toSeconds() + "s");
        where.setStackTrace(thread.getStackTrace());
        LOGGER.error("The sends ran out of time, so this is where they were", where);
    }

    private static void setBlock(ServerLevel level, BlockPos pos, Block block) {
        level.getServer().submit(() -> level.setBlockAndUpdate(pos, block.defaultBlockState())).join();
    }

    // Sends until the service has had `count` requests, giving up after `WAIT_FOR_SEND`, and returns
    // how many it's had
    private static int sendUntil(ChangeSender sender, AtomicInteger requests, int count) throws InterruptedException {
        final var giveUp = Instant.now().plus(WAIT_FOR_SEND);
        while (requests.get() < count && Instant.now().isBefore(giveUp)) {
            sender.sendDuring(Duration.ofMillis(10));
        }
        return requests.get();
    }

    private static void addChanged(ServerLevel level, ChangedChunks changed, long chunk) {
        level.getServer().submit(() -> changed.add(level.dimension(), chunk)).join();
    }
}
