package dev.seeruk.scry.api;

import java.util.Objects;
import java.util.regex.Pattern;

/**
 * Checks for what mods give the API, so a mistake fails where it's made.
 */
final class Checks {
    // A namespace and a path, as the game's IDs have
    private static final Pattern ID = Pattern.compile("[a-z0-9_.-]+:[a-z0-9_./-]+");

    private Checks() {}

    /**
     * Fails if a value isn't an ID like the game's, e.g. {@code minecraft:overworld}.
     *
     * @param value The value to check.
     * @param what What the value is, for the message if it fails.
     * @return The value.
     */
    static String id(String value, String what) {
        Objects.requireNonNull(value, what);
        if (!ID.matcher(value).matches()) {
            throw new IllegalArgumentException(
                what + " has to be a namespace and a path, e.g. minecraft:overworld, but is " + value
            );
        }
        return value;
    }

    /**
     * Fails if a value is blank, or has more characters than it can, counting each Unicode code
     * point as one.
     *
     * @param value The value to check.
     * @param most The most characters it can have.
     * @param what What the value is, for the message if it fails.
     * @return The value.
     */
    static String text(String value, int most, String what) {
        Objects.requireNonNull(value, what);
        if (value.isBlank()) {
            throw new IllegalArgumentException(what + " can't be blank");
        }
        final var length = value.codePointCount(0, value.length());
        if (length > most) {
            throw new IllegalArgumentException(
                what + " can have up to " + most + " characters, but has " + length + ": " + value
            );
        }
        return value;
    }
}
