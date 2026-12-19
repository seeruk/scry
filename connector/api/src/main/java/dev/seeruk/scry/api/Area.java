package dev.seeruk.scry.api;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * A part of a map with a name, an outline, and maybe a description, e.g. a claim, or a zone.
 *
 * @param dimension The ID of the dimension it's in, e.g. {@code minecraft:overworld}.
 * @param name The area's name, up to {@value #MAX_NAME_LENGTH} characters.
 * @param description More about it, up to {@value #MAX_DESCRIPTION_LENGTH} characters, or empty
 *     if there's none.
 * @param rectangles The blocks it covers, which can touch or overlap. The area covers every block
 *     in any of them, and it must have at least one.
 */
public record Area(String dimension, String name, Optional<String> description, List<Rectangle> rectangles) {
    /**
     * The most characters an area's name can have, counting each Unicode code point as one.
     */
    public static final int MAX_NAME_LENGTH = 50;
    /**
     * The most characters an area's description can have, counting each Unicode code point as one.
     */
    public static final int MAX_DESCRIPTION_LENGTH = 200;

    /**
     * Makes an area, failing if any of it is wrong, e.g. a name that's too long, or no rectangles.
     */
    public Area {
        Checks.id(dimension, "An area's dimension");
        Checks.text(name, MAX_NAME_LENGTH, "An area's name");
        Objects.requireNonNull(description, "An area's description");
        description.ifPresent(text -> Checks.text(text, MAX_DESCRIPTION_LENGTH, "An area's description"));
        rectangles = List.copyOf(rectangles);
        if (rectangles.isEmpty()) {
            throw new IllegalArgumentException("An area has to have at least one rectangle: " + name);
        }
    }

    /**
     * Makes an area with no description.
     *
     * @param dimension The ID of the dimension it's in, e.g. {@code minecraft:overworld}.
     * @param name The area's name, up to {@value #MAX_NAME_LENGTH} characters.
     * @param rectangles The blocks it covers, of which there must be at least one.
     */
    public Area(String dimension, String name, List<Rectangle> rectangles) {
        this(dimension, name, Optional.empty(), rectangles);
    }

    /**
     * Returns this area with a description.
     *
     * @param description More about it, up to {@value #MAX_DESCRIPTION_LENGTH} characters.
     * @return The area with the description.
     */
    public Area withDescription(String description) {
        return new Area(dimension, name, Optional.of(description), rectangles);
    }
}
