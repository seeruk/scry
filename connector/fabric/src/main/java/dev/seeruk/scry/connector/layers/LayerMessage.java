package dev.seeruk.scry.connector.layers;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.seeruk.scry.api.Area;
import dev.seeruk.scry.api.Layer;
import dev.seeruk.scry.api.Rectangle;
import dev.seeruk.scry.connector.service.Formats;

import java.util.Collection;
import java.util.List;
import java.util.Set;

/**
 * Writes other mods' layers to send to the service, in the format that {@code docs/layer-format.md}
 * describes.
 */
public final class LayerMessage {
    private static final Gson GSON = new Gson();

    private LayerMessage() {}

    /**
     * Writes layers as JSON, leaving out the hidden ones, and any areas in a dimension with no map.
     *
     * @param layers The layers, in the order they were first set.
     * @param mappedDimensions The IDs of the dimensions that have maps, e.g.
     *     {@code minecraft:overworld}.
     * @param hidden The IDs of the layers that aren't sent.
     * @return The layers' message.
     */
    public static String write(List<Layer> layers, Set<String> mappedDimensions, Collection<String> hidden) {
        final var written = new JsonArray();
        for (final var layer : layers) {
            if (!hidden.contains(layer.id())) {
                written.add(layer(layer, mappedDimensions));
            }
        }
        final var message = new JsonObject();
        message.addProperty("format", Formats.LAYERS);
        message.add("layers", written);
        return GSON.toJson(message);
    }

    private static JsonObject layer(Layer layer, Set<String> mappedDimensions) {
        final var areas = new JsonArray();
        for (final var area : layer.areas()) {
            if (mappedDimensions.contains(area.dimension())) {
                areas.add(area(area));
            }
        }
        final var json = new JsonObject();
        json.addProperty("id", layer.id());
        json.addProperty("name", layer.name());
        layer.colour().ifPresent(rgb -> json.addProperty("colour", String.format("#%06x", rgb)));
        json.add("areas", areas);
        return json;
    }

    private static JsonObject area(Area area) {
        final var rectangles = new JsonArray();
        for (final var rectangle : area.rectangles()) {
            rectangles.add(rectangle(rectangle));
        }
        final var json = new JsonObject();
        json.addProperty("dimension", area.dimension());
        json.addProperty("name", area.name());
        area.description().ifPresent(description -> json.addProperty("description", description));
        json.add("rectangles", rectangles);
        return json;
    }

    private static JsonArray rectangle(Rectangle rectangle) {
        final var json = new JsonArray();
        json.add(rectangle.west());
        json.add(rectangle.north());
        json.add(rectangle.east());
        json.add(rectangle.south());
        return json;
    }
}
