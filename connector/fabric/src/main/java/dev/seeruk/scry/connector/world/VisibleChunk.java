package dev.seeruk.scry.connector.world;

import net.minecraft.world.level.ChunkPos;

import java.util.List;

/**
 * What can be seen of an explored chunk on a map. Everything in it goes from the bottom layer up,
 * then from north to south, then from west to east.
 *
 * @param pos The chunk's position.
 * @param blocks The chunk's visible blocks.
 * @param light The light in each space that a visible side faces, once each. It has daylight in the
 *     higher 4 bits, and light from other blocks in the lower 4. Some of the spaces are just
 *     outside of the chunk, and a block's {@link VisibleBlock#INSIDE} faces its own space.
 * @param biomes The ID of the biome at each column's highest visible block, or at the bottom of the
 *     world if the column has none.
 */
public record VisibleChunk(ChunkPos pos, List<VisibleBlock> blocks, byte[] light, List<String> biomes) {}
