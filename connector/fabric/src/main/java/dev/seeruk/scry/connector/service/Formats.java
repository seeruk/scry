package dev.seeruk.scry.connector.service;

import java.util.List;
import java.util.Map;

/**
 * The version of each format that the connector sends to the service. Each goes up when the service
 * would have to change to read it.
 */
public final class Formats {
    public static final int MAPS = 1;
    public static final int CHUNKS = 1;
    // It has to be the version that the asset exporter that comes with the connector makes
    public static final int ASSET_PACK = 1;
    public static final int BIOMES = 1;
    public static final int STATUS = 1;
    public static final int LAYERS = 1;

    // By the names that the service gives them
    private static final Map<String, Integer> SENT = Map.of(
        "maps", MAPS, "chunks", CHUNKS, "asset_pack", ASSET_PACK, "biomes", BIOMES, "status", STATUS, "layers", LAYERS
    );

    private Formats() {}

    /**
     * Returns the formats that the connector sends newer versions of than the service reads, or that
     * the service doesn't read at all, by the names that the service gives them.
     *
     * @param newest The newest version of each format that the service reads.
     */
    static List<String> tooNew(Map<String, Integer> newest) {
        return SENT.entrySet().stream()
            .filter(sent -> newest.getOrDefault(sent.getKey(), 0) < sent.getValue())
            .map(Map.Entry::getKey)
            .sorted()
            .toList();
    }
}
