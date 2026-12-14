package dev.seeruk.scry.connector.config;

import org.snakeyaml.engine.v2.api.Load;
import org.snakeyaml.engine.v2.api.LoadSettings;
import org.snakeyaml.engine.v2.exceptions.MarkedYamlEngineException;
import org.snakeyaml.engine.v2.exceptions.YamlEngineException;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Config as YAML reads it: maps of settings, lists, and plain values like strings and numbers.
 */
final class ConfigTree {
    private ConfigTree() {}

    /**
     * Parses a YAML config file. An empty file (or one with only comments) has no settings.
     *
     * @param label What's being parsed, e.g. the file's name.
     * @param yaml The raw YAML to parse.
     */
    static Map<?, ?> parse(String label, String yaml) {
        final Object parsed;
        try {
            parsed = new Load(LoadSettings.builder().setLabel(label).build()).loadFromString(yaml);
        } catch (YamlEngineException e) {
            throw new ConfigException(label + " isn't valid YAML" + lineOf(e));
        }

        return switch (parsed) {
            case null -> Map.of();
            case Map<?, ?> map -> map;
            default -> throw new ConfigException(label + " should contain settings, e.g. 'setting: value'");
        };
    }

    // Only says where the problem is, as YAML's own messages can have secrets from the file in them
    private static String lineOf(YamlEngineException e) {
        if (e instanceof MarkedYamlEngineException marked && marked.getProblemMark().isPresent()) {
            return " on line " + (marked.getProblemMark().get().getLine() + 1);
        }
        return "";
    }

    /**
     * Merges {@code overrides} over {@code defaults}, section by section. Anything else (e.g. a
     * list) is replaced whole, and an empty setting keeps its default.
     *
     * @throws ConfigException if one of the sections isn't a section in {@code overrides}
     */
    static Map<Object, Object> merge(Map<?, ?> defaults, Map<?, ?> overrides) {
        final var merged = new LinkedHashMap<Object, Object>(defaults);
        overrides.forEach((key, value) -> {
            if (value == null) {
                return;
            }
            if (!(defaults.get(key) instanceof Map<?, ?> defaultSection)) {
                merged.put(key, value);
                return;
            }
            if (!(value instanceof Map<?, ?> section)) {
                throw new ConfigException("'" + key + "' should have settings in it, each like 'setting: value'");
            }
            merged.put(key, merge(defaultSection, section));
        });
        return merged;
    }

    /**
     * Lists every setting in {@code overrides} that's not in {@code defaults}, as dotted paths
     * (e.g. {@code service.address}).
     */
    static List<String> unknownKeys(Map<?, ?> defaults, Map<?, ?> overrides) {
        final var unknown = new ArrayList<String>();
        collectUnknownKeys("", defaults, overrides, unknown);
        return unknown;
    }

    private static void collectUnknownKeys(String path, Map<?, ?> defaults, Map<?, ?> overrides, List<String> unknown) {
        overrides.forEach((key, value) -> {
            if (!defaults.containsKey(key)) {
                unknown.add(path + nameOf(key));
            } else if (defaults.get(key) instanceof Map<?, ?> defaultSection && value instanceof Map<?, ?> section) {
                collectUnknownKeys(path + key + ".", defaultSection, section, unknown);
            }
        });
    }

    // Leaves out anything that isn't a name, as it can have a secret in it, e.g. `key:secret`
    private static String nameOf(Object key) {
        final var name = String.valueOf(key);
        return name.matches("\\w+") ? name : "?";
    }
}
