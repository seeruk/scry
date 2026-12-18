package dev.seeruk.scry.connector.world;

import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ChunkMap;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.util.ProblemReporter;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.entity.BannerBlockEntity;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.chunk.LevelChunkSection;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.chunk.storage.SerializableChunkData;
import net.minecraft.world.level.storage.TagValueInput;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ExecutionException;

/**
 * Reads explored chunks, without loading any into the world. It must not be used on the server's
 * main thread, as it waits for that to copy chunks.
 */
final class ChunkReader {
    private static final Logger LOGGER = LoggerFactory.getLogger(ChunkReader.class);
    private static final String BANNER_ID = "minecraft:banner";

    private final ServerLevel level;
    private final boolean readsBannerNames;
    private final ChunkMap storage;
    private final CompoundTag upgradeContext;

    /**
     * @param level The dimension to read chunks from.
     * @param readsBannerNames Whether banners' names are read, or left out of every chunk.
     */
    ChunkReader(ServerLevel level, boolean readsBannerNames) {
        this.level = level;
        this.readsBannerNames = readsBannerNames;
        this.storage = level.getChunkSource().chunkMap;
        this.upgradeContext = ChunkMap.getChunkDataFixContextTag(
            level.dimension(), level.getChunkSource().getGenerator().getTypeNameForDataFixer()
        );
    }

    /**
     * Reads the chunks that have been explored, leaving out any that haven't, or that can't be
     * read. Loaded chunks are copied as they are now, and the rest as they were last saved.
     */
    Map<ChunkPos, ChunkCopy> read(Collection<ChunkPos> positions) throws InterruptedException {
        final var chunks = copyLoaded(positions);
        // One at a time, so there's never a queue of them for players' chunks to wait behind
        for (final var pos : positions) {
            if (!chunks.containsKey(pos)) {
                readSaved(pos).ifPresent(chunk -> chunks.put(pos, chunk));
            }
        }
        return chunks;
    }

    private Map<ChunkPos, ChunkCopy> copyLoaded(Collection<ChunkPos> positions) throws InterruptedException {
        final var copying = level.getServer().submit(() -> {
            final var chunks = new HashMap<ChunkPos, ChunkCopy>();
            for (final var pos : positions) {
                final var chunk = level.getChunkSource().getChunkNow(pos.x(), pos.z());
                if (chunk != null) {
                    chunks.put(pos, copy(chunk));
                }
            }
            return chunks;
        });
        try {
            return copying.get();
        } catch (ExecutionException e) {
            throw new IllegalStateException("Couldn't copy loaded chunks", e.getCause());
        }
    }

    private ChunkCopy copy(LevelChunk chunk) {
        final var sections = new HashMap<Integer, LevelChunkSection>();
        for (var i = 0; i < chunk.getSectionsCount(); i++) {
            sections.put(chunk.getSectionYFromSectionIndex(i), chunk.getSection(i).copy());
        }
        return new ChunkCopy(chunk.getPos(), sections, Optional.empty(), bannerNames(chunk));
    }

    // Names are kept as they are, as working out their text can wait until they're off the main
    // thread
    private Map<BlockPos, Component> bannerNames(LevelChunk chunk) {
        if (!readsBannerNames) {
            return Map.of();
        }
        final var names = new HashMap<BlockPos, Component>();
        for (final var entity : chunk.getBlockEntities().values()) {
            if (entity instanceof BannerBlockEntity banner && banner.getCustomName() != null) {
                names.put(banner.getBlockPos(), banner.getCustomName());
            }
        }
        return names;
    }

    private Optional<ChunkCopy> readSaved(ChunkPos pos) throws InterruptedException {
        try {
            return storage.read(pos).get()
                .map(this::parse)
                .filter(ChunkReader::isExplored)
                .map(chunk -> copy(pos, chunk));
        } catch (ExecutionException | RuntimeException e) {
            LOGGER.warn("Couldn't read chunk {}, so it's left off the map", pos, e);
            return Optional.empty();
        }
    }

    private SerializableChunkData parse(CompoundTag tag) {
        final var version = SharedConstants.getCurrentVersion().dataVersion().version();
        final var upgraded = storage.upgradeChunkTag(tag, -1, upgradeContext, version);
        return SerializableChunkData.parse(level, level.palettedContainerFactory(), upgraded);
    }

    private static boolean isExplored(SerializableChunkData chunk) {
        return chunk.chunkStatus() == ChunkStatus.FULL || isWaitingForUpgrade(chunk);
    }

    // The game says that chunks from before 26.4 are only partly generated, until they're next
    // loaded. The status that they'll go back to is the one they had.
    private static boolean isWaitingForUpgrade(SerializableChunkData chunk) {
        return chunk.chunkStatus() != ChunkStatus.FULL
            && chunk.retroGen() != null
            && chunk.retroGen().targetStatus() == ChunkStatus.FULL;
    }

    // Uses the position it was read from, as the game does, since the one saved in it can be wrong
    // (e.g. if region files have been renamed)
    private ChunkCopy copy(ChunkPos pos, SerializableChunkData chunk) {
        final var sections = new HashMap<Integer, LevelChunkSection>();
        for (final var section : chunk.sectionData()) {
            // Sections past the top and bottom of the world only have light
            if (section.chunkSection() != null) {
                sections.put(section.y(), section.chunkSection());
            }
        }
        // Some can be missing, e.g. if a data pack has made the world deeper since it was saved
        for (var y = level.getMinSectionY(); y <= level.getMaxSectionY(); y++) {
            sections.computeIfAbsent(y, _ -> new LevelChunkSection(level.palettedContainerFactory()));
        }

        final var biomes = Optional.ofNullable(chunk.noiseBiomeChunk()).filter(_ -> isWaitingForUpgrade(chunk));
        return new ChunkCopy(pos, sections, biomes, bannerNames(pos, chunk.blockEntities()));
    }

    // Reads names as the game does, leaving out any it can't read
    private Map<BlockPos, Component> bannerNames(ChunkPos pos, List<CompoundTag> blockEntities) {
        if (!readsBannerNames) {
            return Map.of();
        }
        final var names = new HashMap<BlockPos, Component>();
        for (final var tag : blockEntities) {
            if (!tag.getStringOr("id", "").equals(BANNER_ID)) {
                continue;
            }
            final var input = TagValueInput.create(ProblemReporter.DISCARDING, level.registryAccess(), tag);
            final var name = BlockEntity.parseCustomNameSafe(input, "CustomName");
            if (name != null) {
                names.put(BlockEntity.getPosFromTag(pos, tag), name);
            }
        }
        return names;
    }
}
