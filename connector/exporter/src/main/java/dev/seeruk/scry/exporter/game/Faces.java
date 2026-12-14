package dev.seeruk.scry.exporter.game;

import com.mojang.blaze3d.platform.Transparency;
import dev.seeruk.scry.exporter.pack.AssetPack;
import dev.seeruk.scry.exporter.pack.Indexed;
import net.minecraft.client.model.geom.builders.UVPair;
import net.minecraft.client.renderer.block.dispatch.BlockStateModelPart;
import net.minecraft.client.renderer.chunk.ChunkSectionLayer;
import net.minecraft.client.resources.model.geometry.BakedQuad;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.state.BlockState;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Utilities for turning the game's faces into an asset pack's.
 */
final class Faces {
    // Enough to keep faces that are only just apart from touching, but not the noise from rotating
    private static final float PRECISION = 100_000;

    private static final int FULL_LIGHT = 15;

    private Faces() {}

    /**
     * Gets the faces of a block's model, and adds their textures and tints to the pack's.
     *
     * @param state The block.
     * @param parts The parts of its model.
     * @param textures Where to add the faces' textures.
     * @param tints Where to add the faces' tints.
     * @param blockTints The block's tints, in the order that the game numbers them.
     */
    static List<AssetPack.Face> of(
        BlockState state,
        List<BlockStateModelPart> parts,
        Indexed<Sprite> textures,
        Indexed<String> tints,
        List<String> blockTints
    ) {
        final var culls = new ArrayList<>(List.of(Direction.values()));
        // The game keeps the faces that are always shown under null
        culls.add(null);

        final var faces = new ArrayList<AssetPack.Face>();
        for (final var part : parts) {
            for (final var cull : culls) {
                for (final var quad : part.getQuads(cull)) {
                    final var texture = textures.add((Sprite) quad.materialInfo().sprite());
                    final var tint = addTint(quad, tints, blockTints);
                    faces.add(of(quad, cull, texture, tint, light(state, quad), hasAmbientOcclusion(state, parts)));
                }
            }
        }
        return faces;
    }

    private static int light(BlockState state, BakedQuad quad) {
        return state.emissiveRendering() ? FULL_LIGHT : quad.materialInfo().lightEmission();
    }

    // The game goes by a model's first part for all of it, and never does this to blocks that give
    // off light
    private static boolean hasAmbientOcclusion(BlockState state, List<BlockStateModelPart> parts) {
        return state.getLightEmission() == 0 && parts.getFirst().useAmbientOcclusion();
    }

    private static AssetPack.Face of(
        BakedQuad quad,
        Direction cull,
        int texture,
        Integer tint,
        int light,
        boolean ambientOcclusion
    ) {
        final var corners = new ArrayList<List<Float>>();
        final var uvs = new ArrayList<List<Float>>();
        for (var i = 0; i < BakedQuad.VERTEX_COUNT; i++) {
            final var corner = quad.position(i);
            final var uv = quad.packedUV(i);
            corners.add(List.of(round(corner.x()), round(corner.y()), round(corner.z())));
            uvs.add(List.of(round(UVPair.unpackU(uv)), round(UVPair.unpackV(uv))));
        }

        final var material = quad.materialInfo();
        final var shade = material.shadeDirectionOverride() == null
            ? quad.direction()
            : material.shadeDirectionOverride();
        return new AssetPack.Face(
            texture,
            corners,
            uvs,
            layer(material.layer()),
            cull == null ? null : cull.getName(),
            shade.getName(),
            tint,
            light,
            ambientOcclusion
        );
    }

    // The game leaves a face as it is if the block has no tint with its number
    private static Integer addTint(BakedQuad quad, Indexed<String> tints, List<String> blockTints) {
        final var number = quad.materialInfo().tintIndex();
        if (number < 0 || number >= blockTints.size()) {
            return null;
        }
        return Tints.add(tints, blockTints.get(number));
    }

    static String layer(Transparency transparency) {
        return layer(ChunkSectionLayer.byTransparency(transparency));
    }

    static String layer(ChunkSectionLayer layer) {
        return layer.name().toLowerCase(Locale.ROOT);
    }

    static float round(float value) {
        // Adding 0 turns -0 into 0, so they're not counted as different
        return Math.round(value * PRECISION) / PRECISION + 0f;
    }
}
