package dev.seeruk.scry.connector.service;

import dev.seeruk.scry.connector.world.VisibleBlock;
import dev.seeruk.scry.connector.world.VisibleChunk;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.SlabBlock;
import net.minecraft.world.level.block.state.properties.SlabType;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.zip.GZIPInputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;

public class ChunkMessageTest {
    @BeforeAll
    static void startGame() {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
    }

    @Test
    void namesStatesAsAssetPacksDo() {
        assertEquals("minecraft:stone", ChunkMessage.name(Blocks.STONE.defaultBlockState()));
        assertEquals(
            "minecraft:oak_slab[type=top,waterlogged=false]",
            ChunkMessage.name(Blocks.OAK_SLAB.defaultBlockState().setValue(SlabBlock.TYPE, SlabType.TOP))
        );
    }

    // Older connectors have to keep working, so if this fails, the format's number has to go up
    @Test
    void writesTheFormatInTheDocs() throws IOException {
        final var stone = Blocks.STONE.defaultBlockState();
        final var chunk = new VisibleChunk(
            new ChunkPos(-1, 70),
            List.of(new VisibleBlock(1, -64, 0, stone, 2), new VisibleBlock(3, -63, 1, stone, 2)),
            new byte[]{(byte) 0xF0, (byte) 0xE4},
            Collections.nCopies(256, "minecraft:plains")
        );

        final var expected = new ByteArrayOutputStream();
        // Format 1, and -64
        expected.writeBytes(new byte[]{1, 127});
        expected.writeBytes(new byte[]{1, 15});
        expected.writeBytes("minecraft:stone".getBytes());
        expected.writeBytes(new byte[]{1, 16});
        expected.writeBytes("minecraft:plains".getBytes());
        // One chunk, at -1 and 70, with the first biome in each column
        expected.writeBytes(new byte[]{1, 1, (byte) 0x8C, 1});
        expected.writeBytes(new byte[256]);
        // Two blocks, at 1 and 275, which are both the first state, with their tops visible
        expected.writeBytes(new byte[]{2, 1, (byte) 0x92, 2, 0, 0, 2, 2});
        expected.writeBytes(new byte[]{(byte) 0xF0, (byte) 0xE4});

        assertArrayEquals(expected.toByteArray(), unzip(ChunkMessage.write(List.of(chunk), -64)));
    }

    private static byte[] unzip(byte[] message) throws IOException {
        try (final var in = new GZIPInputStream(new ByteArrayInputStream(message))) {
            return in.readAllBytes();
        }
    }
}
