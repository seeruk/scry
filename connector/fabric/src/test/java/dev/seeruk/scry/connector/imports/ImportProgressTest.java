package dev.seeruk.scry.connector.imports;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

public class ImportProgressTest {
    @TempDir
    private Path folder;

    @Test
    void startsWithNothingDone() throws IOException {
        assertEquals(ImportProgress.NONE, ImportProgress.read(file()));
    }

    @Test
    void readsWhatWasWritten() throws IOException {
        final var progress = ImportProgress.NONE.with(new Region(0, 0)).with(new Region(-1, 2));
        progress.write(file());
        assertEquals(progress, ImportProgress.read(file()));

        ImportProgress.FINISHED.write(file());
        assertEquals(ImportProgress.FINISHED, ImportProgress.read(file()));
    }

    @Test
    void failsIfTheFileIsNotValid() throws IOException {
        Files.createDirectories(file().getParent());
        Files.writeString(file(), "{\"finished\": false");

        assertThrows(IOException.class, () -> ImportProgress.read(file()));
    }

    private Path file() {
        return folder.resolve("scry/import.json");
    }
}
