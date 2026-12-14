package dev.seeruk.scry.connector.config;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class ConfigTreeTest {
    private static final Map<?, ?> DEFAULTS = Map.of("name", "default", "section", Map.of("a", 1, "b", 2));

    @Test
    void mergesSections() {
        assertEquals(
            Map.of("name", "default", "section", Map.of("a", 1, "b", 3)),
            ConfigTree.merge(DEFAULTS, ConfigTree.parse("test", "section:\n  b: 3\n"))
        );
    }

    @Test
    void keepsTheDefaultForAnEmptySetting() {
        assertEquals(DEFAULTS, ConfigTree.merge(DEFAULTS, ConfigTree.parse("test", "name:\n")));
    }

    @Test
    void findsUnknownKeys() {
        assertEquals(
            List.of("naem", "section.c"),
            ConfigTree.unknownKeys(DEFAULTS, ConfigTree.parse("test", "naem: x\nsection:\n  c: 3\n"))
        );
    }

    @Test
    void leavesOutUnknownKeysThatAreNotNames() {
        final var settings = ConfigTree.parse("test", "section: {b: 'x', key:secret}\n");

        assertEquals(List.of("section.?"), ConfigTree.unknownKeys(DEFAULTS, settings));
    }

    @Test
    void readsAnEmptyFileAsNoSettings() {
        assertEquals(Map.of(), ConfigTree.parse("test", "# Nothing yet\n"));
    }

    @Test
    void failsWithoutSettings() {
        assertThrows(ConfigException.class, () -> ConfigTree.parse("test", "- a\n- b\n"));
    }

    @Test
    void saysWhichLineIsNotValid() {
        final var error = assertThrows(
            ConfigException.class, () -> ConfigTree.parse("test", "address: a\nkey: \"secret\" x\n")
        );

        assertTrue(error.getMessage().contains("line 2"), error.getMessage());
    }
}
