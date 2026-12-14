package dev.seeruk.scry.exporter.game;

import com.mojang.blaze3d.platform.Transparency;
import com.mojang.blaze3d.vertex.VertexConsumer;
import dev.seeruk.scry.exporter.pack.AssetPack;
import dev.seeruk.scry.exporter.pack.Indexed;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

/**
 * Takes the place of the graphics chip for a model that's drawn by code, and keeps the faces it's
 * given. Every four corners make a face.
 */
final class FaceRecorder implements VertexConsumer {
    // For models that only give their corners, as their texture doesn't move with them
    private static final List<List<Float>> WHOLE_TEXTURE = List.of(
        List.of(0f, 0f), List.of(0f, 1f), List.of(1f, 1f), List.of(1f, 0f)
    );

    private final List<AssetPack.Face> faces = new ArrayList<>();
    private final Sprite texture;
    private final int textureIndex;
    private final Indexed<String> tints;

    private final List<List<Float>> corners = new ArrayList<>();
    private final List<List<Float>> uvs = new ArrayList<>();
    private int colour = -1;

    /**
     * @param texture The texture that the model's drawn with.
     * @param textures Where to add the texture.
     * @param tints Where to add any colours the model's drawn in.
     */
    FaceRecorder(Sprite texture, Indexed<Sprite> textures, Indexed<String> tints) {
        this.texture = texture;
        this.textureIndex = textures.add(texture);
        this.tints = tints;
    }

    /**
     * Finishes the last face.
     *
     * @return Every face that's been drawn.
     */
    List<AssetPack.Face> finish() {
        finishFace();
        return List.copyOf(faces);
    }

    @Override
    public VertexConsumer addVertex(float x, float y, float z) {
        finishFace();
        corners.add(List.of(Faces.round(x), Faces.round(y), Faces.round(z)));
        return this;
    }

    @Override
    public VertexConsumer setUv(float u, float v) {
        uvs.add(List.of(u, v));
        return this;
    }

    @Override
    public VertexConsumer setColor(int colour) {
        this.colour = colour;
        return this;
    }

    @Override
    public VertexConsumer setColor(int red, int green, int blue, int alpha) {
        return setColor(alpha << 24 | red << 16 | green << 8 | blue);
    }

    private void finishFace() {
        if (corners.size() < 4) {
            return;
        }
        // Flat boxes have sides with no area, which can't be seen
        if (new HashSet<>(corners).size() > 2) {
            faces.add(face());
        }
        corners.clear();
        uvs.clear();
        colour = -1;
    }

    private AssetPack.Face face() {
        // Rounding can move a corner just inside the next pixel, which might be transparent, so the
        // exact ones are used to check for that
        final var exactUvs = uvs.isEmpty() ? WHOLE_TEXTURE : uvs;
        final var roundedUvs = exactUvs.stream()
            .map(uv -> List.of(Faces.round(uv.getFirst()), Faces.round(uv.getLast())))
            .toList();
        final var tint = Tints.add(tints, Tints.hex(colour));
        return new AssetPack.Face(
            textureIndex,
            List.copyOf(corners),
            roundedUvs,
            Faces.layer(transparency(exactUvs)),
            null,
            null,
            tint,
            0,
            false
        );
    }

    private Transparency transparency(List<List<Float>> uvs) {
        final var us = uvs.stream().mapToDouble(List::getFirst).summaryStatistics();
        final var vs = uvs.stream().mapToDouble(List::getLast).summaryStatistics();
        return texture.contents().computeTransparency(
            (float) us.getMin(), (float) vs.getMin(), (float) us.getMax(), (float) vs.getMax()
        );
    }

    // Nothing else about a corner is kept

    @Override
    public VertexConsumer setUv1(int u, int v) {
        return this;
    }

    @Override
    public VertexConsumer setUv2(int u, int v) {
        return this;
    }

    @Override
    public VertexConsumer setUv3(float u, float v) {
        return this;
    }

    @Override
    public VertexConsumer setNormal(float x, float y, float z) {
        return this;
    }

    @Override
    public VertexConsumer setLineWidth(float width) {
        return this;
    }
}
