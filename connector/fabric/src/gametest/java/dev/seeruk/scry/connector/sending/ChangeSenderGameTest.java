package dev.seeruk.scry.connector.sending;

import com.sun.net.httpserver.HttpServer;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.ServiceClient;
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

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.file.Files;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicInteger;

public class ChangeSenderGameTest {
    private static final ConnectorConfig.Changes CONFIG = new ConnectorConfig.Changes(
        Duration.ofMillis(1), Duration.ofMillis(1), 4
    );
    // Sends are spread out up to 20 times as the server gets busy, which it can be with other tests,
    // and the first read of a tile loads its chunks, so how long a send takes varies a lot
    private static final Duration WAIT_FOR_NO_SEND = Duration.ofMillis(500);
    private static final Duration WAIT_FOR_SEND = Duration.ofSeconds(10);

    // Game tests' ticks go as fast as they can, so it needs lots of them to wait for the sends.
    // It sends what's changed once, then nothing when the chunk's said to have changed again but
    // looks the same, then the chunk again once it really changes
    @GameTest(maxTicks = 10_000_000)
    public void sendsChunksOnlyWhenTheyLookDifferent(GameTestHelper helper) throws IOException {
        final var level = helper.getLevel();
        // Far from the other tests, and from where any of them read, so nothing else changes the tile
        // or loads its chunks
        final var pos = helper.absolutePos(new BlockPos(-9000, 1, -9000));
        final var chunk = ChunkPos.pack(pos);

        final var requests = new AtomicInteger();
        final var service = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        service.createContext("/connector/worlds/one/maps/changes/chunks", exchange -> {
            exchange.getRequestBody().readAllBytes();
            requests.incrementAndGet();
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
        });
        service.start();

        final var address = URI.create("http://127.0.0.1:" + service.getAddress().getPort());
        final var client = new ServiceClient(address, "one", "key");
        final var changed = new ChangedChunks();
        final var caughtUp = Files.createTempFile("scry-changes", ".json");
        final var sender = new ChangeSender(level.getServer(), client, changed, CONFIG, caughtUp);
        final var reader = new TileReader(level, MapKind.SURFACE, Optional.empty(), new Workspace(), true);
        sender.add(new SentMap("changes", level, reader));

        // Changes happen in loaded chunks, and this one would otherwise be unloaded between steps
        final var chunkPos = ChunkPos.containing(pos);
        level.setChunkForced(chunkPos.x(), chunkPos.z(), true);

        final var counts = CompletableFuture.supplyAsync(() -> {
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
        });

        helper.succeedWhen(() -> {
            helper.assertTrue(counts.isDone(), "Still sending");
            helper.assertValueEqual(counts.join(), List.of(1, 1, 2), "requests after each change");
            level.setChunkForced(chunkPos.x(), chunkPos.z(), false);
            client.close();
            service.stop(0);
            try {
                Files.deleteIfExists(caughtUp);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        });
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
