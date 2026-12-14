package dev.seeruk.scry.exporter.game;

import com.mojang.blaze3d.platform.NativeImage;
import com.mojang.blaze3d.platform.Transparency;
import dev.seeruk.scry.exporter.pack.AssetPack;
import net.minecraft.client.renderer.texture.SpriteContents;
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.client.resources.metadata.animation.AnimationFrame;
import net.minecraft.client.resources.metadata.animation.AnimationMetadataSection;
import net.minecraft.client.resources.metadata.animation.FrameSize;
import net.minecraft.resources.Identifier;
import net.minecraft.server.packs.resources.Resource;

import java.awt.image.BufferedImage;
import java.io.IOException;
import java.util.List;
import java.util.Optional;
import java.util.stream.IntStream;

/**
 * A texture for the game to make models with, read without the native code its own need. It has an
 * atlas to itself, so a model's texture coordinates go from 0 to 1 across it.
 */
final class Sprite extends TextureAtlasSprite {
    private final BufferedImage sheet;
    private final Optional<AnimationMetadataSection> animation;

    /**
     * @param atlas The atlas the game expects to find it in.
     * @param name What it's called, e.g. {@code minecraft:block/stone}.
     * @param sheet Every frame of it, in rows.
     * @param frame The size of a frame.
     * @param animation How it's animated, if it is.
     */
    private Sprite(
        Identifier atlas,
        Identifier name,
        BufferedImage sheet,
        FrameSize frame,
        Optional<AnimationMetadataSection> animation
    ) {
        super(atlas, new Contents(name, sheet, frame), frame.width(), frame.height(), 0, 0, 0);
        this.sheet = sheet;
        this.animation = animation;
    }

    /**
     * Reads a texture from a file.
     *
     * @param atlas The atlas the game expects to find it in.
     * @param name What it's called, e.g. {@code minecraft:block/stone}.
     * @param resource The file.
     */
    static Sprite read(Identifier atlas, Identifier name, Resource resource) throws IOException {
        final var sheet = Images.read(resource);
        final var animation = resource.metadata().getSection(AnimationMetadataSection.TYPE);
        if (animation.isEmpty()) {
            return still(atlas, name, sheet);
        }

        final var frame = animation.get().calculateFrameSize(sheet.getWidth(), sheet.getHeight());
        if (sheet.getWidth() % frame.width() != 0 || sheet.getHeight() % frame.height() != 0) {
            throw new IOException("It doesn't divide evenly into its frames");
        }
        return new Sprite(atlas, name, sheet, frame, animation);
    }

    /**
     * Makes a texture that isn't animated.
     *
     * @param atlas The atlas the game expects to find it in.
     * @param name What it's called, e.g. {@code minecraft:block/stone}.
     * @param image What it looks like.
     */
    static Sprite still(Identifier atlas, Identifier name, BufferedImage image) {
        final var frame = new FrameSize(image.getWidth(), image.getHeight());
        return new Sprite(atlas, name, image, frame, Optional.empty());
    }

    /**
     * Every frame of it, or only the first if it isn't animated.
     */
    BufferedImage frames() {
        if (animation().isPresent()) {
            return sheet;
        }
        return sheet.getSubimage(0, 0, contents().width(), contents().height());
    }

    /**
     * How it's animated, or nothing if there's only one frame to show.
     */
    Optional<AssetPack.Animation> animation() {
        return animation
            .map(section -> new AssetPack.Animation(frames(section), section.interpolatedFrames()))
            .filter(shown -> shown.frames().size() > 1);
    }

    private List<AssetPack.Frame> frames(AnimationMetadataSection section) {
        final var frameCount = sheet.getWidth() / contents().width() * (sheet.getHeight() / contents().height());
        final var listed = section.frames()
            .orElseGet(() -> IntStream.range(0, frameCount).mapToObj(AnimationFrame::new).toList());
        return listed.stream()
            .map(frame -> new AssetPack.Frame(frame.index(), frame.timeOr(section.defaultFrameTime())))
            .filter(frame -> frame.index() >= 0 && frame.index() < frameCount && frame.ticks() > 0)
            .toList();
    }

    /**
     * Makes a texture when it's needed.
     */
    interface Maker {
        Sprite make() throws IOException;
    }

    private static final class Contents extends SpriteContents {
        private final BufferedImage sheet;

        Contents(Identifier name, BufferedImage sheet, FrameSize frame) {
            super(name, frame, unreadableImage(frame));
            this.sheet = sheet;
        }

        // The game keeps images in native memory. It never reads one with no transparency, so this
        // doesn't need any, and the methods that would've read it are replaced below.
        private static NativeImage unreadableImage(FrameSize frame) {
            return new NativeImage(NativeImage.Format.RGB, frame.width(), frame.height(), false, 1);
        }

        @Override
        public Transparency transparency() {
            return computeTransparency(0, 0, 1, 1);
        }

        @Override
        public Transparency computeTransparency(float u0, float v0, float u1, float v1) {
            // At least a pixel, as some faces are so thin that they're only on a texture's edge
            final var right = Math.clamp((int) Math.ceil(Math.max(u0, u1) * width()), 1, width());
            final var bottom = Math.clamp((int) Math.ceil(Math.max(v0, v1) * height()), 1, height());
            final var left = Math.clamp((int) Math.floor(Math.min(u0, u1) * width()), 0, right - 1);
            final var top = Math.clamp((int) Math.floor(Math.min(v0, v1) * height()), 0, bottom - 1);

            var transparency = Transparency.NONE;
            for (var frameY = 0; frameY < sheet.getHeight(); frameY += height()) {
                for (var frameX = 0; frameX < sheet.getWidth(); frameX += width()) {
                    final var part = sheet.getSubimage(frameX + left, frameY + top, right - left, bottom - top);
                    transparency = transparency.or(Images.transparency(part));
                }
            }
            return transparency;
        }
    }
}
