package dev.seeruk.scry.connector.sending;

import it.unimi.dsi.fastutil.longs.LongSet;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.ChunkPos;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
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

    @Test
    void findsChunksSavedSinceATime() throws IOException {
        final var header = ByteBuffer.allocate(8192);
        // The chunk at 1, 0 in the region, saved before the time, then the one at 2, 1, saved at it
        header.putInt(4, 2 << 8 | 1).putInt(4096 + 4, 999);
        header.putInt(4 * 34, 3 << 8 | 1).putInt(4096 + 4 * 34, 1000);
        // The one at 3, 0 has a time but isn't stored, as it's been deleted
        header.putInt(4096 + 4 * 3, 2000);
        Files.write(folder.resolve("r.-1.2.mca"), header.array());

        assertEquals(
            LongSet.of(ChunkPos.pack(-30, 65)),
            new Region(-1, 2).chunksSavedSince(folder, Instant.ofEpochSecond(1000))
        );
    }

    @Test
    void findsNoChunksSavedWithoutAFile() throws IOException {
        assertEquals(LongSet.of(), new Region(0, 0).chunksSavedSince(folder, Instant.EPOCH));
    }

    private void createFiles(String... names) throws IOException {
        for (final var name : names) {
            Files.createFile(folder.resolve(name));
        }
    }
}
