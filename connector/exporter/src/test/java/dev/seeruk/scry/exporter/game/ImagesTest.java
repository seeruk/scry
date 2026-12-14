package dev.seeruk.scry.exporter.game;

import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

public class ImagesTest {
    @Test
    void readsGreyWithoutBrighteningIt() throws IOException {
        final var grey = new BufferedImage(1, 1, BufferedImage.TYPE_BYTE_GRAY);
        grey.getRaster().setSample(0, 0, 0, 100);

        assertEquals(0xFF646464, Images.read(png(grey)).getRGB(0, 0));
    }

    @Test
    void readsColoursAndTransparency() throws IOException {
        final var colour = new BufferedImage(1, 1, BufferedImage.TYPE_INT_ARGB);
        colour.setRGB(0, 0, 0x80FF0040);

        assertEquals(0x80FF0040, Images.read(png(colour)).getRGB(0, 0));
    }

    @Test
    void readsGreyWithATransparentShade() throws IOException {
        // Each has a pixel of 0, which is transparent, then one of 1, with 2 and 4 bits for each
        final var twoBits = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABAgAAAACb+Tj3AAAAAnRSTlMAAHaTzTgAAAAKSURBVHicYxAAAAASABGlVsdOAAAA"
            + "AElFTkSuQmCC";
        final var fourBits = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABBAAAAAAUuc1XAAAAAnRSTlMAAHaTzTgAAAAKSURBVHicY2AEAAADAAJL9d3qAAAA"
            + "AElFTkSuQmCC";

        assertArrayEquals(new int[]{0, 0xFF555555}, pixels(twoBits));
        assertArrayEquals(new int[]{0, 0xFF111111}, pixels(fourBits));
    }

    @Test
    void refusesWhatIsntAnImage() {
        assertThrows(IOException.class, () -> Images.read(new ByteArrayInputStream(new byte[]{1, 2, 3})));
    }

    private static int[] pixels(String png) throws IOException {
        final var image = Images.read(new ByteArrayInputStream(Base64.getDecoder().decode(png)));
        return image.getRGB(0, 0, image.getWidth(), 1, null, 0, image.getWidth());
    }

    private static ByteArrayInputStream png(BufferedImage image) throws IOException {
        final var out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return new ByteArrayInputStream(out.toByteArray());
    }
}
