package dev.seeruk.scry.exporter;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

public class MainTest {
    @TempDir
    private Path folder;

    @Test
    void downloadsNothingUntilTheEulaIsAccepted() throws Exception {
        final var gameFiles = folder.resolve("game-files");
        final var output = folder.resolve("assets.zip");

        final var exitCode = Main.run("--game-files", gameFiles.toString(), output.toString());

        assertNotEquals(0, exitCode);
        assertFalse(Files.exists(gameFiles));
        assertFalse(Files.exists(output));
    }
}
