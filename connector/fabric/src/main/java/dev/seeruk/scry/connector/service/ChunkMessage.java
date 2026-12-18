package dev.seeruk.scry.connector.service;

import dev.seeruk.scry.connector.world.VisibleBlock;
import dev.seeruk.scry.connector.world.VisibleChunk;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.zip.GZIPOutputStream;

/**
 * Writes chunks to send to the service, in the format that {@code docs/chunk-format.md} describes.
 */
public final class ChunkMessage {
    static final int FORMAT = 4;

    private static final int LAYER = 16 * 16;
    // The bit in a block's sides that says it has some that show water
    private static final int SHOWS_WATER = 1 << 7;

    private final ByteArrayOutputStream chunks = new ByteArrayOutputStream();
    private final Map<BlockState, Integer> states = new LinkedHashMap<>();
    private final Map<String, Integer> biomes = new LinkedHashMap<>();
    private final int minY;

    private ChunkMessage(int minY) {
        this.minY = minY;
    }

    /**
     * Writes a message with some chunks, compressed with gzip.
     *
     * @param chunks The chunks to write.
     * @param minY The lowest Y in the chunks' world.
     */
    public static byte[] write(List<VisibleChunk> chunks, int minY) {
        final var message = new ChunkMessage(minY);
        for (final var chunk : chunks) {
            message.addChunk(chunk);
        }

        final var out = new ByteArrayOutputStream();
        try (final var compressed = new GZIPOutputStream(out)) {
            compressed.write(message.header(chunks.size()));
            message.chunks.writeTo(compressed);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    // Everything before the chunks, which is only known once they've all been added
    private byte[] header(int chunkCount) {
        final var out = new ByteArrayOutputStream();
        writeNumber(out, FORMAT);
        writeSigned(out, minY);
        writeNames(out, states.keySet().stream().map(ChunkMessage::name).toList());
        writeNames(out, List.copyOf(biomes.keySet()));
        writeNumber(out, chunkCount);
        return out.toByteArray();
    }

    private void addChunk(VisibleChunk chunk) {
        writeSigned(chunks, chunk.pos().x());
        writeSigned(chunks, chunk.pos().z());
        for (final var biome : chunk.biomes()) {
            final var index = addIfNew(biomes, biome);
            writeNumber(chunks, index);
        }

        // Positions, states, and sides are each written for all of the blocks at once, as similar
        // numbers next to each other compress much better
        writeNumber(chunks, chunk.blocks().size());
        var last = 0;
        for (final var block : chunk.blocks()) {
            final var position = position(block);
            writeNumber(chunks, position - last);
            last = position;
        }
        for (final var block : chunk.blocks()) {
            final var index = addIfNew(states, block.state());
            writeNumber(chunks, index);
        }
        for (final var block : chunk.blocks()) {
            chunks.write(block.waterSides() == 0 ? block.sides() : block.sides() | SHOWS_WATER);
        }
        for (final var block : chunk.blocks()) {
            if (block.waterSides() != 0) {
                chunks.write(block.waterSides());
            }
        }
        chunks.writeBytes(chunk.light());
        addFluidCorners(chunk);
        // Passages are always left out (see ADR 0014)
        writeNumber(chunks, 0);
        addBanners(chunk);
    }

    private void addFluidCorners(VisibleChunk chunk) {
        final var blocks = chunk.blocks();
        writeNumber(chunks, (int) blocks.stream().filter(block -> block.fluidCorners() != 0).count());
        var last = 0;
        for (var i = 0; i < blocks.size(); i++) {
            final var corners = blocks.get(i).fluidCorners();
            if (corners != 0) {
                writeNumber(chunks, i - last);
                last = i;
                for (var corner = 0; corner < 4; corner++) {
                    chunks.write(corners >>> corner * 8);
                }
            }
        }
    }

    private void addBanners(VisibleChunk chunk) {
        writeNumber(chunks, chunk.banners().size());
        var last = 0;
        for (final var banner : chunk.banners()) {
            writeNumber(chunks, banner.block() - last);
            last = banner.block();
            writeText(chunks, banner.colour());
            writeText(chunks, banner.name());
        }
    }

    private int position(VisibleBlock block) {
        return (block.y() - minY) * LAYER + block.z() * 16 + block.x();
    }

    // Gives the value's index
    private static <T> int addIfNew(Map<T, Integer> indexes, T value) {
        final var existing = indexes.putIfAbsent(value, indexes.size());
        return existing == null ? indexes.size() - 1 : existing;
    }

    /**
     * A state's name: its block's ID, then its properties as an asset pack has them. A bottom oak
     * slab's is {@code minecraft:oak_slab[type=bottom,waterlogged=false]}.
     */
    static String name(BlockState state) {
        final var block = BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
        final var properties = new ArrayList<Property.Value<?>>(state.getValues().toList());
        if (properties.isEmpty()) {
            return block;
        }
        return properties.stream()
            .sorted(Comparator.comparing(value -> value.property().getName()))
            .map(value -> value.property().getName() + "=" + value.valueName())
            .collect(Collectors.joining(",", block + "[", "]"));
    }

    private static void writeNames(ByteArrayOutputStream out, List<String> names) {
        writeNumber(out, names.size());
        for (final var name : names) {
            writeText(out, name);
        }
    }

    // As the number of bytes, then the text in UTF-8
    private static void writeText(ByteArrayOutputStream out, String text) {
        final var bytes = text.getBytes(StandardCharsets.UTF_8);
        writeNumber(out, bytes.length);
        out.writeBytes(bytes);
    }

    // As 7 bits in each byte, from the lowest, with the highest bit set if there are more to come
    private static void writeNumber(ByteArrayOutputStream out, int number) {
        var left = number;
        while (left >>> 7 != 0) {
            out.write(left & 0x7F | 0x80);
            left >>>= 7;
        }
        out.write(left);
    }

    // With the sign in the lowest bit, so that small negative numbers are small too
    private static void writeSigned(ByteArrayOutputStream out, int number) {
        writeNumber(out, number << 1 ^ number >> 31);
    }
}
