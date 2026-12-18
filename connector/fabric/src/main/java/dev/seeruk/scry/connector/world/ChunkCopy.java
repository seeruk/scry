package dev.seeruk.scry.connector.world;

import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.biome.NoiseBiomeChunk;
import net.minecraft.world.level.chunk.LevelChunkSection;

import java.util.Map;
import java.util.Optional;

/**
 * A copy of an explored chunk, which is safe to read on any thread.
 *
 * @param pos The chunk's position.
 * @param sections The chunk's sections, by their Y.
 * @param unfinishedBiomes The chunk's biomes before they've been upgraded, if it was saved by a
 *     version before 26.4. Its sections don't have any until then.
 * @param bannerNames The names of its named banners, by their positions in the world.
 */
record ChunkCopy(
    ChunkPos pos,
    Map<Integer, LevelChunkSection> sections,
    Optional<NoiseBiomeChunk> unfinishedBiomes,
    Map<BlockPos, Component> bannerNames
) {}
