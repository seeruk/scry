package dev.seeruk.scry.exporter.game;

import com.mojang.blaze3d.platform.Transparency;

import net.minecraft.server.packs.resources.Resource;
import org.w3c.dom.Element;

import javax.imageio.ImageIO;
import javax.imageio.metadata.IIOMetadata;
import java.awt.color.ColorSpace;
import java.awt.image.BufferedImage;
import java.awt.image.Raster;
import java.io.IOException;
import java.io.InputStream;
import java.util.OptionalInt;

/**
 * Utilities for images, which treat them as the game does.
 */
final class Images {
    private Images() {}

    static BufferedImage read(Resource resource) throws IOException {
        try (final var in = resource.open()) {
            return read(in);
        }
    }

    static BufferedImage read(InputStream in) throws IOException {
        final var reader = ImageIO.getImageReadersByFormatName("png").next();
        try (final var png = ImageIO.createImageInputStream(in)) {
            reader.setInput(png);
            final var image = reader.read(0);
            return copy(image, transparentGrey(reader.getImageMetadata(0)));
        } finally {
            reader.dispose();
        }
    }

    private static BufferedImage copy(BufferedImage image, OptionalInt transparentGrey) {
        final var isGrey = image.getColorModel().getColorSpace().getType() == ColorSpace.TYPE_GRAY;
        final var raster = image.getRaster();
        final var copy = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_ARGB);
        for (var y = 0; y < image.getHeight(); y++) {
            for (var x = 0; x < image.getWidth(); x++) {
                if (transparentGrey.isPresent() && raster.getSample(x, y, 0) == transparentGrey.getAsInt()) {
                    continue;
                }
                copy.setRGB(x, y, isGrey ? grey(raster, x, y) : image.getRGB(x, y));
            }
        }
        return copy;
    }

    // Grey images can have one shade that's transparent, which Java ignores for some of them
    private static OptionalInt transparentGrey(IIOMetadata metadata) {
        final var root = (Element) metadata.getAsTree("javax_imageio_png_1.0");
        final var transparent = (Element) root.getElementsByTagName("tRNS_Grayscale").item(0);
        if (transparent == null) {
            return OptionalInt.empty();
        }
        return OptionalInt.of(Integer.parseInt(transparent.getAttribute("gray")));
    }

    static Transparency transparency(BufferedImage image) {
        var hasTransparent = false;
        var hasTranslucent = false;
        for (var y = 0; y < image.getHeight(); y++) {
            for (var x = 0; x < image.getWidth(); x++) {
                final var alpha = image.getRGB(x, y) >>> 24;
                hasTransparent |= alpha == 0;
                hasTranslucent |= alpha != 0 && alpha != 255;
            }
        }
        return Transparency.of(hasTransparent, hasTranslucent);
    }

    // Java brightens grey images when it turns them into colours, and many of the game's textures
    // are grey (e.g. grass, which is tinted), so their values are read as they are
    private static int grey(Raster raster, int x, int y) {
        final var grey = sample(raster, x, y, 0);
        final var alpha = raster.getNumBands() == 2 ? sample(raster, x, y, 1) : 255;
        return alpha << 24 | grey << 16 | grey << 8 | grey;
    }

    private static int sample(Raster raster, int x, int y, int band) {
        final var max = (1 << raster.getSampleModel().getSampleSize(band)) - 1;
        return raster.getSample(x, y, band) * 255 / max;
    }
}
