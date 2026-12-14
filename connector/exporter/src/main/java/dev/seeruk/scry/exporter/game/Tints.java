package dev.seeruk.scry.exporter.game;

import dev.seeruk.scry.exporter.pack.Indexed;
import net.minecraft.client.color.block.BlockTintSource;
import net.minecraft.client.renderer.BiomeColors;
import net.minecraft.client.renderer.block.BlockAndTintGetter;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.CardinalLighting;
import net.minecraft.world.level.ColorResolver;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.lighting.LevelLightEngine;
import net.minecraft.world.level.material.FluidState;

import java.util.Map;

/**
 * Utilities for the colours that blocks are tinted with.
 */
final class Tints {
    private static final String WHITE = hex(0xFFFFFF);

    // The tints that depend on the biome a block's in, by how the game gets them from it
    private static final Map<ColorResolver, String> BIOME_TINTS = Map.of(
        BiomeColors.GRASS_COLOR_RESOLVER, "grass",
        BiomeColors.FOLIAGE_COLOR_RESOLVER, "foliage",
        BiomeColors.DRY_FOLIAGE_COLOR_RESOLVER, "dry_foliage",
        BiomeColors.WATER_COLOR_RESOLVER, "water"
    );

    private Tints() {}

    /**
     * Works out a tint for a block in a world, as a colour (e.g. {@code #ff0000}), or as the name
     * of one that depends on the biome.
     */
    static String of(BlockTintSource source, BlockState state) {
        final var level = new TintProbe();
        final var colour = source.colorInWorld(state, level, BlockPos.ZERO);
        return level.biomeTint == null ? hex(colour) : level.biomeTint;
    }

    /**
     * Adds a tint to a look's, unless it's white, which doesn't change anything.
     *
     * @return The tint's index, or null if it's white.
     */
    static Integer add(Indexed<String> tints, String tint) {
        if (tint.equals(WHITE)) {
            return null;
        }
        return tints.add(tint);
    }

    static String hex(int colour) {
        return "#%06x".formatted(colour & 0xFFFFFF);
    }

    // An empty world, which remembers the tint it's been asked for
    private static final class TintProbe implements BlockAndTintGetter {
        private String biomeTint;

        @Override
        public int getBlockTint(BlockPos pos, ColorResolver resolver) {
            biomeTint = BIOME_TINTS.get(resolver);
            if (biomeTint == null) {
                throw new IllegalStateException("The game has a tint from biomes that isn't known about");
            }
            return 0;
        }

        @Override
        public CardinalLighting cardinalLighting() {
            return EMPTY.cardinalLighting();
        }

        @Override
        public LevelLightEngine getLightEngine() {
            return EMPTY.getLightEngine();
        }

        @Override
        public BlockEntity getBlockEntity(BlockPos pos) {
            return EMPTY.getBlockEntity(pos);
        }

        @Override
        public BlockState getBlockState(BlockPos pos) {
            return EMPTY.getBlockState(pos);
        }

        @Override
        public FluidState getFluidState(BlockPos pos) {
            return EMPTY.getFluidState(pos);
        }

        @Override
        public int getHeight() {
            return EMPTY.getHeight();
        }

        @Override
        public int getMinY() {
            return EMPTY.getMinY();
        }
    }
}
