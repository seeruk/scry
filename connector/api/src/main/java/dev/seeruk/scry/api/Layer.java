package dev.seeruk.scry.api;

import java.util.List;
import java.util.Objects;
import java.util.OptionalInt;

/**
 * A named group of areas that a mod puts on maps, which visitors can show or hide together. Areas
 * in a dimension that has no map aren't shown.
 *
 * @param id Identifies the layer, so it must be unique on the server. Like the game's IDs, it's a
 *     namespace and a path, e.g. the mod's ID, then what the layer has
 *     ({@code seers-resource-zones:zones}).
 * @param name The layer's name, up to {@value #MAX_NAME_LENGTH} characters.
 * @param colour The layer's colour, as {@code 0xRRGGBB}, or empty for the map to pick one.
 * @param areas Its areas, which can be none.
 */
public record Layer(String id, String name, OptionalInt colour, List<Area> areas) {
    /**
     * The most characters a layer's name can have, counting each Unicode code point as one.
     */
    public static final int MAX_NAME_LENGTH = 50;

    /**
     * Makes a layer, failing if any of it is wrong, e.g. an ID that isn't a namespace and a path.
     */
    public Layer {
        Checks.id(id, "A layer's ID");
        Checks.text(name, MAX_NAME_LENGTH, "A layer's name");
        Objects.requireNonNull(colour, "A layer's colour");
        colour.ifPresent(rgb -> {
            if (rgb < 0 || rgb > 0xFFFFFF) {
                throw new IllegalArgumentException(
                    "A layer's colour has to be from 0x000000 to 0xFFFFFF, but is 0x" + Integer.toHexString(rgb)
                );
            }
        });
        areas = List.copyOf(areas);
    }

    /**
     * Makes a layer with no colour of its own, so the map picks one.
     *
     * @param id Identifies the layer, so it must be unique on the server, e.g.
     *     {@code seers-resource-zones:zones}.
     * @param name The layer's name, up to {@value #MAX_NAME_LENGTH} characters.
     * @param areas Its areas, which can be none.
     */
    public Layer(String id, String name, List<Area> areas) {
        this(id, name, OptionalInt.empty(), areas);
    }

    /**
     * Returns this layer with a colour of its own.
     *
     * @param rgb The colour, as {@code 0xRRGGBB}.
     * @return The layer with the colour.
     */
    public Layer withColour(int rgb) {
        return new Layer(id, name, OptionalInt.of(rgb), areas);
    }
}
