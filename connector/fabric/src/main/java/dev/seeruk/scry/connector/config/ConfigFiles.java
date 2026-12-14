package dev.seeruk.scry.connector.config;

import com.mojang.serialization.JavaOps;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/**
 * Utilities for reading the connector's config.
 *
 * <p>The defaults are in {@value #DEFAULTS}, which is written to the config folder for owners to
 * read. Their own settings go in {@value #SETTINGS}, which only needs the ones they've changed.
 */
public final class ConfigFiles {
    static final String DEFAULTS = "config.dist.yml";
    static final String SETTINGS = "config.yml";

    private static final Logger LOGGER = LoggerFactory.getLogger(ConfigFiles.class);

    private ConfigFiles() {}

    /**
     * Loads the config, after updating the defaults in its folder, and logs any unknown settings.
     *
     * @param folder The folder that the config is in, which is made if it's not there.
     * @throws ConfigException if the config can't be read, or isn't valid
     */
    public static ConnectorConfig load(Path folder) {
        final var defaults = defaults();
        final var settingsFile = folder.resolve(SETTINGS);
        writeDefaults(folder, defaults);

        final var defaultTree = ConfigTree.parse(DEFAULTS, defaults);
        final var settings = Files.exists(settingsFile) ? ConfigTree.parse(SETTINGS, read(settingsFile)) : Map.of();
        for (final var setting : ConfigTree.unknownSettings(defaultTree, settings)) {
            LOGGER.warn("Unknown setting at '{}' in {} (a typo, or no longer used?)", setting, settingsFile);
        }

        return ConnectorConfig.CODEC.parse(JavaOps.INSTANCE, ConfigTree.merge(defaultTree, settings))
            .getOrThrow(error -> new ConfigException("Invalid config in " + settingsFile + ": " + error));
    }

    private static String defaults() {
        try (final var file = ConfigFiles.class.getResourceAsStream("/scry/" + DEFAULTS)) {
            return new String(file.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new ConfigException("Couldn't read the default config", e);
        }
    }

    // It's only there for owners to read, so the server can still start without it
    private static void writeDefaults(Path folder, String defaults) {
        final var file = folder.resolve(DEFAULTS);
        try {
            Files.createDirectories(folder);
            if (!Files.exists(file) || !Files.readString(file).equals(defaults)) {
                Files.writeString(file, defaults);
            }
        } catch (IOException e) {
            LOGGER.warn("Couldn't update {}, so it may be out of date", file, e);
        }
    }

    private static String read(Path file) {
        try {
            return Files.readString(file);
        } catch (IOException e) {
            throw new ConfigException("Couldn't read " + file, e);
        }
    }
}
