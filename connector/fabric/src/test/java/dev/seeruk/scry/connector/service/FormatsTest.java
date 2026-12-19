package dev.seeruk.scry.connector.service;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

public class FormatsTest {
    @Test
    void listsNothingIfTheServiceReadsEveryFormat() {
        final var newest = Map.of(
            "maps", 1, "chunks", 2, "asset_pack", 1, "biomes", 1, "status", 1, "layers", 1, "other", 1
        );

        assertEquals(List.of(), Formats.tooNew(newest));
    }

    @Test
    void listsFormatsThatTheServiceOnlyReadsOlderVersionsOfOrDoesNotRead() {
        final var newest = Map.of("maps", 1, "chunks", 0, "biomes", 1, "status", 0, "layers", 1);

        assertEquals(List.of("asset_pack", "chunks", "status"), Formats.tooNew(newest));
    }
}
