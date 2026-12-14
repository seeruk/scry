package dev.seeruk.scry.connector.config;

/**
 * Thrown if the config can't be read, or isn't valid.
 */
public final class ConfigException extends RuntimeException {
    ConfigException(String message) {
        super(message);
    }

    ConfigException(String message, Throwable cause) {
        super(message, cause);
    }
}
