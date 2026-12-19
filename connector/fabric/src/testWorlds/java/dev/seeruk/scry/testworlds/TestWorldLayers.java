package dev.seeruk.scry.testworlds;

import com.google.gson.Gson;
import dev.seeruk.scry.api.Area;
import dev.seeruk.scry.api.Layer;
import dev.seeruk.scry.api.Rectangle;
import dev.seeruk.scry.api.ScryLayers;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.loader.api.FabricLoader;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * Puts the areas of the worlds that {@code test-worlds/make.sh} makes on their maps through Scry's
 * API, as another mod would. They're in a file that only those worlds have, written as
 * {@code docs/layer-format.md} has layers for pages.
 */
public class TestWorldLayers implements ModInitializer {
    private static final Gson GSON = new Gson();

    private static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve("scry-test-worlds/layers.json");

    @Override
    public void onInitialize() {
        ServerLifecycleEvents.SERVER_STARTING.register(_ -> setLayers());
    }

    /**
     * Sets each of the layers in the file, if there is one.
     */
    private static void setLayers() {
        if (!Files.exists(FILE)) {
            return;
        }
        try (final var reader = Files.newBufferedReader(FILE)) {
            for (final var layer : GSON.fromJson(reader, LayersFile.class).layers()) {
                ScryLayers.set(layer.toLayer());
            }
        } catch (IOException e) {
            throw new UncheckedIOException("Couldn't read the test worlds' layers from " + FILE, e);
        }
    }

    private record LayersFile(List<FileLayer> layers) {}

    /**
     * A layer as the file has it.
     *
     * @param id The layer's ID.
     * @param name The layer's name.
     * @param colour The layer's colour, as {@code #rrggbb}, or null for the map to pick one.
     * @param areas The layer's areas.
     */
    private record FileLayer(String id, String name, String colour, List<FileArea> areas) {
        Layer toLayer() {
            final var layer = new Layer(id, name, areas.stream().map(FileArea::toArea).toList());
            if (colour == null) {
                return layer;
            }
            return layer.withColour(Integer.parseInt(colour.substring(1), 16));
        }
    }

    /**
     * An area as the file has it.
     *
     * @param dimension The ID of the area's dimension.
     * @param name The area's name.
     * @param description More about the area, or null if there's none.
     * @param rectangles The blocks the area covers, each as its west, north, east, and south.
     */
    private record FileArea(String dimension, String name, String description, List<int[]> rectangles) {
        Area toArea() {
            final var area = new Area(dimension, name, rectangles.stream().map(FileArea::toRectangle).toList());
            if (description == null) {
                return area;
            }
            return area.withDescription(description);
        }

        private static Rectangle toRectangle(int[] sides) {
            return new Rectangle(sides[0], sides[1], sides[2], sides[3]);
        }
    }
}
