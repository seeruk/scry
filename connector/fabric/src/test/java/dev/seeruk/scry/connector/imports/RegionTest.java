package dev.seeruk.scry.connector.imports;

import net.minecraft.core.BlockPos;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

public class RegionTest {
    @TempDir
    private Path folder;

    @Test
    void findsRegionsFromTheNearest() throws IOException {
        createFiles("r.0.0.mca", "r.-3.0.mca", "r.1.1.mca");

        assertEquals(
            List.of(new Region(1, 1), new Region(0, 0), new Region(-3, 0)),
            Region.in(folder, new BlockPos(700, 64, 700))
        );
    }

    @Test
    void ignoresOtherFiles() throws IOException {
        createFiles("r.0.0.mca", "c.4.5.mcc", "r.99999999999.0.mca", "notes.txt");

        assertEquals(List.of(new Region(0, 0)), Region.in(folder, BlockPos.ZERO));
    }

    @Test
    void findsNothingWithoutAFolder() throws IOException {
        assertEquals(List.of(), Region.in(folder.resolve("missing"), BlockPos.ZERO));
    }

    private void createFiles(String... names) throws IOException {
        for (final var name : names) {
            Files.createFile(folder.resolve(name));
        }
    }
}
