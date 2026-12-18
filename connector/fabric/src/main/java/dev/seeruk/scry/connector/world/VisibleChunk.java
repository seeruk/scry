package dev.seeruk.scry.connector.world;

import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Block;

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
 * @param banners The named banners whose blocks are visible.
 */
public record VisibleChunk(
    ChunkPos pos, List<VisibleBlock> blocks, byte[] light, List<String> biomes, List<VisibleBanner> banners
) {
    private static final long MULTIPLIER = 0x9E3779B97F4A7C15L;

    /**
     * A hash of what can be seen, which is only the same from one run of the server to the next if
     * the game's blocks are too, as it goes by the IDs of block states.
     */
    public long contentHash() {
        var hash = mix(0, blocks.size());
        for (final var block : blocks) {
            hash = mix(hash, block.x() | block.z() << 4 | (long) block.y() << 8);
            hash = mix(hash, Block.getId(block.state()));
            hash = mix(hash, block.sides() | (long) block.waterSides() << 8);
            hash = mix(hash, block.fluidCorners());
        }
        for (final var space : light) {
            hash = mix(hash, space);
        }
        for (final var biome : biomes) {
            hash = mix(hash, biome.hashCode());
        }
        hash = mix(hash, banners.size());
        for (final var banner : banners) {
            hash = mix(hash, banner.block());
            hash = mix(hash, banner.colour().hashCode());
            hash = mix(hash, banner.name().hashCode());
        }
        return hash;
    }

    private static long mix(long hash, long value) {
        return (hash ^ value) * MULTIPLIER + 1;
    }
}
