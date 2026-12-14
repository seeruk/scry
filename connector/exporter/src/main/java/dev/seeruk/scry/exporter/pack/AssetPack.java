package dev.seeruk.scry.exporter.pack;

import java.awt.image.BufferedImage;
import java.util.List;
import java.util.Map;

/**
 * Everything a map is drawn with. Its parts are written as they are here, so a change to one is a
 * change to the format, which {@code docs/asset-pack.md} describes.
 *
 * @param details What the pack was made from.
 * @param blocks How blocks look.
 * @param images Every image in the pack, by its path.
 */
public record AssetPack(Details details, Blocks blocks, Map<String, BufferedImage> images) {
    /**
     * The version of the format. It goes up when something reading the pack would have to change.
     */
    public static final int FORMAT = 1;

    public record Details(int format, String minecraft, List<String> resourcePacks) {}

    /**
     * @param blocks Each block's states, with the index of each state's look.
     * @param looks Every look in the pack.
     * @param models Every model in the pack, as the indexes of its faces.
     * @param faces Every face in the pack.
     * @param fluids How each fluid looks.
     * @param textures Every texture in the pack.
     */
    public record Blocks(
        Map<String, Map<String, Integer>> blocks,
        List<Look> looks,
        List<List<Integer>> models,
        List<Face> faces,
        Map<String, Fluid> fluids,
        List<Texture> textures
    ) {}

    /**
     * @param variants The models it's picked from.
     * @param tints The colours its faces are tinted with, e.g. {@code grass} or {@code #ff0000}.
     * @param hides The sides it completely covers, so what's behind them can't be seen.
     * @param joins The sides that aren't drawn when the same block's next to them.
     */
    public record Look(List<Variant> variants, List<String> tints, List<String> hides, List<String> joins) {}

    public record Variant(int weight, int model) {}

    /**
     * @param texture The index of its texture.
     * @param corners Where its corners are, in blocks, anticlockwise from the front.
     * @param uvs Where each corner is on the texture, from 0 to 1.
     * @param layer Whether it's {@code solid}, {@code cutout}, or {@code translucent}.
     * @param cull The side it's hidden with, or null if it's always shown.
     * @param shade The side it's shaded as, or null to go by its angle.
     * @param tint The index of its tint, or null if it isn't tinted.
     * @param light The least light it's drawn with, from 0 to 15.
     * @param ambientOcclusion Whether blocks around it darken its corners.
     */
    public record Face(
        int texture,
        List<List<Float>> corners,
        List<List<Float>> uvs,
        String layer,
        String cull,
        String shade,
        Integer tint,
        int light,
        boolean ambientOcclusion
    ) {}

    /**
     * @param still The index of the texture for its top when it's still.
     * @param flowing The index of the texture for its sides, and its top when it's flowing.
     * @param overlay The index of the texture for its sides by some blocks (e.g. glass), or null if
     *     it's the same.
     * @param layer Whether it's {@code solid}, {@code cutout}, or {@code translucent}.
     * @param tint The colour it's tinted with, or null if it isn't tinted.
     */
    public record Fluid(int still, int flowing, Integer overlay, String layer, String tint) {}

    /**
     * @param name What the game calls it.
     * @param image The path of its image in the pack.
     * @param width The width of a frame, in pixels.
     * @param height The height of a frame, in pixels.
     * @param animation How it's animated, or null if it isn't.
     */
    public record Texture(String name, String image, int width, int height, Animation animation) {}

    /**
     * @param frames The frames to show, in order.
     * @param interpolate Whether each frame fades into the next.
     */
    public record Animation(List<Frame> frames, boolean interpolate) {}

    /**
     * @param index Which frame of the image it is, counting along each row in turn.
     * @param ticks How long it's shown for.
     */
    public record Frame(int index, int ticks) {}
}
