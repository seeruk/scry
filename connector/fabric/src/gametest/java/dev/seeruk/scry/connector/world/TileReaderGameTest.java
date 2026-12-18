package dev.seeruk.scry.connector.world;

import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.world.level.Level;

import java.util.List;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;

public class TileReaderGameTest {
    @GameTest(maxTicks = 400)
    public void lightsDimensionsWithNoDayOrNightAsIfInDaylight(GameTestHelper helper) {
        final var nether = helper.getLevel().getServer().getLevel(Level.NETHER);
        // Generates it, so that it's been explored
        nether.getChunk(0, 0);

        final var reader = new TileReader(nether, MapKind.CAVE, Optional.empty(), new Workspace(), true);
        final var reading = CompletableFuture.supplyAsync(() -> {
            try {
                return reader.read(new Tile(0, 0));
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        });
        helper.succeedWhen(() -> {
            helper.assertTrue(reading.isDone(), "Still reading");
            final List<VisibleChunk> chunks = reading.join();
            helper.assertFalse(chunks.isEmpty(), "Read nothing");
            for (final var chunk : chunks) {
                for (final var light : chunk.light()) {
                    helper.assertValueEqual(light >> 4 & 15, 15, "daylight");
                }
            }
        });
    }
}
