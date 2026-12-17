package dev.seeruk.scry.connector.world;

import java.util.Locale;

/**
 * Which of a dimension's blocks are on a map.
 */
public enum MapKind {
    /** What daylight reaches or can be seen from the sky, so not caves or sealed rooms. */
    SURFACE,
    /** Everything that touches air or a fluid, however deep it is. */
    CAVE;

    /**
     * @return The kind's name, as it's written in the config, and sent to the service.
     */
    public String key() {
        return name().toLowerCase(Locale.ROOT);
    }
}
