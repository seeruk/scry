package dev.seeruk.scry.connector.service;

import dev.seeruk.scry.connector.world.VisibleBanner;
import dev.seeruk.scry.connector.world.VisibleBlock;
import dev.seeruk.scry.connector.world.VisibleChunk;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.BannerBlock;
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
        final var banner = Blocks.BANNER.red().defaultBlockState().setValue(BannerBlock.ROTATION, 0);
        final var seagrass = Blocks.SEAGRASS.defaultBlockState();
        final var chunk = new VisibleChunk(
            new ChunkPos(-1, 70),
            List.of(
                new VisibleBlock(1, -64, 0, stone, 2, 0, 0),
                new VisibleBlock(3, -63, 1, banner, 2, 0, 0),
                new VisibleBlock(3, -62, 1, seagrass, 66, 2, 0xFFE3C8E3)
            ),
            new byte[]{(byte) 0xF0, (byte) 0xE4, (byte) 0xF0},
            Collections.nCopies(256, "minecraft:plains"),
            List.of(new VisibleBanner(1, "red", "Home"))
        );

        final var expected = new ByteArrayOutputStream();
        // Format 4, and -64
        expected.writeBytes(new byte[]{4, 127});
        expected.writeBytes(new byte[]{3, 15});
        expected.writeBytes("minecraft:stone".getBytes());
        expected.write(32);
        expected.writeBytes("minecraft:red_banner[rotation=0]".getBytes());
        expected.write(18);
        expected.writeBytes("minecraft:seagrass".getBytes());
        expected.writeBytes(new byte[]{1, 16});
        expected.writeBytes("minecraft:plains".getBytes());
        // One chunk, at -1 and 70, with the first biome in each column
        expected.writeBytes(new byte[]{1, 1, (byte) 0x8C, 1});
        expected.writeBytes(new byte[256]);
        // Three blocks, at 1, 275, and 531, which are each of the states in turn, with their tops
        // visible. The last one's inside is too, and its top shows water.
        expected.writeBytes(new byte[]{3, 1, (byte) 0x92, 2, (byte) 0x80, 2, 0, 1, 2, 2, 2, (byte) 0xC2, 2});
        expected.writeBytes(new byte[]{(byte) 0xF0, (byte) 0xE4, (byte) 0xF0});
        // The last block's water has its corners at 227, 200, 227, and 255
        expected.writeBytes(new byte[]{1, 2, (byte) 0xE3, (byte) 0xC8, (byte) 0xE3, (byte) 0xFF});
        // No passages
        expected.write(0);
        // One banner, which is the second block, with its colour and name
        expected.writeBytes(new byte[]{1, 1, 3});
        expected.writeBytes("red".getBytes());
        expected.write(4);
        expected.writeBytes("Home".getBytes());

        assertArrayEquals(expected.toByteArray(), unzip(ChunkMessage.write(List.of(chunk), -64)));
    }

    private static byte[] unzip(byte[] message) throws IOException {
        try (final var in = new GZIPInputStream(new ByteArrayInputStream(message))) {
            return in.readAllBytes();
        }
    }
}
