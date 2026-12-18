package dev.seeruk.scry.connector.world;

import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.core.BlockPos;
import net.minecraft.core.SectionPos;
import net.minecraft.core.component.DataComponents;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.entity.BannerBlockEntity;
import net.minecraft.world.level.block.state.BlockState;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

public class ChunkReaderGameTest {
    @GameTest
    public void readsLoadedChunksAsTheyAreNow(GameTestHelper helper) {
        helper.setBlock(1, 1, 1, Blocks.SPONGE);
        final var pos = helper.absolutePos(new BlockPos(1, 1, 1));

        final var reading = read(helper.getLevel(), ChunkPos.containing(pos));
        helper.succeedWhen(() -> {
            helper.assertTrue(reading.isDone(), "Still reading");
            helper.assertValueEqual(block(reading.join(), pos), Blocks.SPONGE.defaultBlockState(), "block");
        });
    }

    @GameTest(maxTicks = 400)
    public void readsSavedChunksWithoutLoadingThem(GameTestHelper helper) {
        final var level = helper.getLevel();
        final var pos = helper.absolutePos(new BlockPos(5000, 1, 5000));
        final var chunk = ChunkPos.containing(pos);
        // This only loads the chunk for a moment
        level.setBlockAndUpdate(pos, Blocks.SPONGE.defaultBlockState());

        helper.startSequence()
            .thenWaitUntil(() -> helper.assertFalse(isLoaded(level, chunk), "Still loaded"))
            .thenExecute(() -> checkSavedChunk(helper, pos));
    }

    private static void checkSavedChunk(GameTestHelper helper, BlockPos pos) {
        final var level = helper.getLevel();
        final var chunk = ChunkPos.containing(pos);
        // It isn't always saved by the time it's unloaded
        level.save(null, true, false);

        final var reading = read(level, chunk);
        helper.succeedWhen(() -> {
            helper.assertTrue(reading.isDone(), "Still reading");
            helper.assertValueEqual(block(reading.join(), pos), Blocks.SPONGE.defaultBlockState(), "block");
            helper.assertFalse(isLoaded(level, chunk), "Loaded the chunk");
        });
    }

    @GameTest
    public void readsLoadedBannerNames(GameTestHelper helper) {
        final var pos = helper.absolutePos(new BlockPos(1, 1, 1));
        placeNamedBanner(helper.getLevel(), pos, "Home");

        final var reading = read(helper.getLevel(), ChunkPos.containing(pos));
        helper.succeedWhen(() -> {
            helper.assertTrue(reading.isDone(), "Still reading");
            helper.assertValueEqual(bannerName(reading.join(), pos), "Home", "name");
        });
    }

    @GameTest(maxTicks = 400)
    public void readsSavedBannerNames(GameTestHelper helper) {
        final var level = helper.getLevel();
        final var pos = helper.absolutePos(new BlockPos(6000, 1, 6000));
        final var chunk = ChunkPos.containing(pos);
        // This only loads the chunk for a moment
        placeNamedBanner(level, pos, "Home");

        helper.startSequence()
            .thenWaitUntil(() -> helper.assertFalse(isLoaded(level, chunk), "Still loaded"))
            .thenExecute(() -> {
                // It isn't always saved by the time it's unloaded
                level.save(null, true, false);
                final var reading = read(level, chunk);
                helper.succeedWhen(() -> {
                    helper.assertTrue(reading.isDone(), "Still reading");
                    helper.assertValueEqual(bannerName(reading.join(), pos), "Home", "name");
                });
            });
    }

    @GameTest(maxTicks = 400)
    public void readsChunksSavedWithTheWrongPosition(GameTestHelper helper) {
        final var level = helper.getLevel();
        final var storage = level.getChunkSource().chunkMap;
        final var saved = new ChunkPos(1000, 1000);
        final var chunk = new ChunkPos(1001, 1000);
        // The chunk says that it's at the other one's position, as if its file had been renamed
        level.getChunk(saved.x(), saved.z());
        level.save(null, true, false);
        final var reading = storage.read(saved)
            .thenCompose(tag -> storage.write(chunk, tag.orElseThrow()))
            .thenCompose(_ -> read(level, chunk));

        helper.succeedWhen(() -> {
            helper.assertTrue(reading.isDone(), "Still reading");
            helper.assertValueEqual(reading.join().get(chunk).pos(), chunk, "position");
        });
    }

    @GameTest
    public void leavesOutUnexploredChunks(GameTestHelper helper) {
        final var level = helper.getLevel();
        final var chunk = ChunkPos.containing(helper.absolutePos(new BlockPos(9000, 1, 9000)));

        final var reading = read(level, chunk);
        helper.succeedWhen(() -> {
            helper.assertTrue(reading.isDone(), "Still reading");
            helper.assertValueEqual(reading.join(), Map.of(), "chunks");
            helper.assertFalse(isLoaded(level, chunk), "Loaded the chunk");
        });
    }

    // On another thread, as reading waits for the server's main thread
    private static CompletableFuture<Map<ChunkPos, ChunkCopy>> read(ServerLevel level, ChunkPos pos) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return new ChunkReader(level, true).read(List.of(pos));
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    private static BlockState block(Map<ChunkPos, ChunkCopy> chunks, BlockPos pos) {
        return chunks.get(ChunkPos.containing(pos))
            .sections()
            .get(SectionPos.blockToSectionCoord(pos.getY()))
            .getBlockState(pos.getX() & 15, pos.getY() & 15, pos.getZ() & 15);
    }

    // As an anvil names it, then it's placed
    private static void placeNamedBanner(ServerLevel level, BlockPos pos, String name) {
        final var item = new ItemStack(Items.BANNER.red());
        item.set(DataComponents.CUSTOM_NAME, Component.literal(name));
        level.setBlockAndUpdate(pos, Blocks.BANNER.red().defaultBlockState());
        final var banner = (BannerBlockEntity) level.getBlockEntity(pos);
        banner.applyComponentsFromItemStack(item);
        banner.setChanged();
    }

    private static String bannerName(Map<ChunkPos, ChunkCopy> chunks, BlockPos pos) {
        return chunks.get(ChunkPos.containing(pos)).bannerNames().get(pos).getString();
    }

    private static boolean isLoaded(ServerLevel level, ChunkPos pos) {
        return level.getChunkSource().getChunkNow(pos.x(), pos.z()) != null;
    }
}
