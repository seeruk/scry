package dev.seeruk.scry.exporter;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class OptionsTest {
    @Test
    void doesntAcceptTheEulaUnlessAsked() {
        assertFalse(Options.parse("assets.zip").eulaAccepted());
        assertTrue(Options.parse("--accept-eula", "assets.zip").eulaAccepted());
    }

    @Test
    void keepsResourcePacksInOrder() {
        final var options = Options.parse("--resource-pack", "top.zip", "--resource-pack", "bottom.zip", "assets.zip");

        assertEquals(List.of(Path.of("top.zip"), Path.of("bottom.zip")), options.resourcePacks());
        assertEquals(Path.of("assets.zip"), options.output());
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "",
        "--accept-eula",
        "one.zip two.zip",
        "--accept-euler assets.zip",
        "assets.zip --game-files",
    })
    void refusesWhatItDoesntUnderstand(String arguments) {
        final var args = arguments.isEmpty() ? new String[0] : arguments.split(" ");

        assertThrows(IllegalArgumentException.class, () -> Options.parse(args));
    }
}
