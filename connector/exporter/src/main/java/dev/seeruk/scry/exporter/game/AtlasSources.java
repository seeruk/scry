package dev.seeruk.scry.exporter.game;

import net.minecraft.client.renderer.texture.atlas.SpriteSource;
import net.minecraft.client.renderer.texture.atlas.SpriteSourceList;
import net.minecraft.client.renderer.texture.atlas.sources.PalettedPermutations;
import net.minecraft.client.renderer.texture.atlas.sources.Unstitcher;
import net.minecraft.client.resources.palette.Palette;
import net.minecraft.client.resources.palette.PaletteMapping;
import net.minecraft.resources.Identifier;
import net.minecraft.server.packs.resources.Resource;
import net.minecraft.server.packs.resources.ResourceManager;
import net.minecraft.util.Mth;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.awt.image.BufferedImage;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.function.Predicate;

/**
 * Works out which textures are in an atlas, and how to make each of them without native code.
 */
final class AtlasSources implements SpriteSource.Output {
    private static final Logger LOGGER = LoggerFactory.getLogger(AtlasSources.class);

    private final ResourceManager resources;
    private final Identifier location;
    private final Map<Identifier, Sprite.Maker> makers = new HashMap<>();

    private AtlasSources(ResourceManager resources, Identifier location) {
        this.resources = resources;
        this.location = location;
    }

    /**
     * Gets what makes each of an atlas's textures, by their names.
     *
     * @param resources The game's resources, with any resource packs over them.
     * @param location The texture that the game would put the atlas in.
     * @param id The atlas's ID, which its list of textures is found by.
     */
    static Map<Identifier, Sprite.Maker> makers(ResourceManager resources, Identifier location, Identifier id) {
        final var atlas = new AtlasSources(resources, location);
        Internals.sources(SpriteSourceList.load(resources, id)).forEach(atlas::addFrom);
        return atlas.makers;
    }

    // The game uses native code to make the textures from some sources, so we make those
    private void addFrom(SpriteSource source) {
        switch (source) {
            case Unstitcher unstitcher -> addRegions(unstitcher);
            case PalettedPermutations permutations -> addRecoloured(permutations);
            default -> source.run(resources, this);
        }
    }

    @Override
    public void add(Identifier name, Resource resource) {
        makers.put(name, () -> Sprite.read(location, name, resource));
    }

    @Override
    public void add(Identifier name, SpriteSource.DiscardableLoader loader) {
        makers.put(name, () -> {
            throw new IOException("The game makes it in a way that isn't known about");
        });
    }

    @Override
    public void removeAll(Predicate<Identifier> condition) {
        makers.keySet().removeIf(condition);
    }

    // Adds textures that are cut out of a bigger one
    private void addRegions(Unstitcher source) {
        texture(source.resource()).ifPresent(resource -> {
            final var sheet = new SharedImage(resource);
            for (final var region : source.regions()) {
                makers.put(region.sprite(), () -> {
                    final var image = cutOut(sheet.get(), region, source.xDivisor(), source.yDivisor());
                    return Sprite.still(location, region.sprite(), image);
                });
            }
        });
    }

    // Adds a copy of each texture for each set of colours
    private void addRecoloured(PalettedPermutations source) {
        for (final var base : source.textures()) {
            texture(base).ifPresent(resource -> source.permutations().forEach((suffix, colours) -> {
                final var name = base.withSuffix(source.separator() + suffix);
                makers.put(name, () -> {
                    final var mapping = PaletteMapping.create(palette(source.paletteKey()), palette(colours));
                    return Sprite.still(location, name, recolour(Images.read(resource), mapping));
                });
            }));
        }
    }

    private Optional<Resource> texture(Identifier name) {
        final var resource = resources.getResource(SpriteSource.TEXTURE_ID_CONVERTER.idToFile(name));
        if (resource.isEmpty()) {
            LOGGER.warn("There's no texture called {}, to make others from", name);
        }
        return resource;
    }

    private Palette palette(Identifier name) throws IOException {
        final var image = Images.read(resources.getResourceOrThrow(Palette.ID_CONVERTER.idToFile(name)));
        return Palette.of(image.getRGB(0, 0, image.getWidth(), image.getHeight(), null, 0, image.getWidth()));
    }

    // Regions are measured in parts of the image, with the divisors saying how many parts it has
    private static BufferedImage cutOut(
        BufferedImage image,
        Unstitcher.Region region,
        double xDivisor,
        double yDivisor
    ) {
        final var xScale = image.getWidth() / xDivisor;
        final var yScale = image.getHeight() / yDivisor;
        return image.getSubimage(
            Mth.floor(region.x() * xScale),
            Mth.floor(region.y() * yScale),
            Mth.floor(region.width() * xScale),
            Mth.floor(region.height() * yScale)
        );
    }

    private static BufferedImage recolour(BufferedImage image, PaletteMapping mapping) {
        final var recoloured = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_ARGB);
        for (var y = 0; y < image.getHeight(); y++) {
            for (var x = 0; x < image.getWidth(); x++) {
                recoloured.setRGB(x, y, mapping.applyAsInt(image.getRGB(x, y)));
            }
        }
        return recoloured;
    }

    // An image that several textures are made from, which is only read once, when it's first needed
    private static final class SharedImage {
        private final Resource resource;
        private BufferedImage image;

        SharedImage(Resource resource) {
            this.resource = resource;
        }

        BufferedImage get() throws IOException {
            if (image == null) {
                image = Images.read(resource);
            }
            return image;
        }
    }
}
