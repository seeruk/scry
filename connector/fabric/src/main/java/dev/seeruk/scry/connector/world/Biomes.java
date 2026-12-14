package dev.seeruk.scry.connector.world;

import net.minecraft.core.Holder;
import net.minecraft.core.QuartPos;
import net.minecraft.core.SectionPos;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.BiomeManager;

import java.util.Map;

/**
 * Finds the biomes of blocks in some chunks next to each other.
 */
final class Biomes {
    private final Map<ChunkPos, ChunkCopy> chunks;
    private final LevelHeightAccessor height;
    private final long seed;

    /**
     * @param chunks The chunks, by their positions.
     * @param height How high the chunks' world goes.
     * @param seed The world's seed.
     */
    Biomes(Map<ChunkPos, ChunkCopy> chunks, LevelHeightAccessor height, long seed) {
        this.chunks = chunks;
        this.height = height;
        this.seed = BiomeManager.obfuscateSeed(seed);
    }

    /**
     * Finds the biome of a block in one of the chunks.
     */
    Holder<Biome> at(ChunkCopy chunk, int x, int y, int z) {
        if (chunk.unfinishedBiomes().isEmpty()) {
            return finished(chunk, x, y, z);
        }

        // The game finds biomes this way when it upgrades a chunk
        return new BiomeManager((quartX, quartY, quartZ) -> unfinished(chunk, quartX, quartY, quartZ), seed)
            .getBiome(x, y, z);
    }

    private Holder<Biome> unfinished(ChunkCopy chunk, int quartX, int quartY, int quartZ) {
        // The position can be in the next chunk, which might not have been explored
        final var pos = new ChunkPos(QuartPos.toSection(quartX), QuartPos.toSection(quartZ));
        final var nearest = chunks.getOrDefault(pos, chunk);
        if (nearest.unfinishedBiomes().isPresent()) {
            return nearest.unfinishedBiomes().get().getNoiseBiome(quartX, quartY, quartZ);
        }
        return finished(nearest, QuartPos.toBlock(quartX), QuartPos.toBlock(quartY), QuartPos.toBlock(quartZ));
    }

    private Holder<Biome> finished(ChunkCopy chunk, int x, int y, int z) {
        final var blockY = Math.clamp(y, height.getMinY(), height.getMaxY());
        return chunk.sections().get(SectionPos.blockToSectionCoord(blockY)).getBiome(x & 15, blockY & 15, z & 15);
    }
}
