package dev.seeruk.scry.connector.sending;

import com.mojang.serialization.Codec;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import it.unimi.dsi.fastutil.longs.LongOpenHashSet;
import it.unimi.dsi.fastutil.longs.LongSet;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.dimension.DimensionType;
import net.minecraft.world.level.storage.LevelResource;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * The position of one of the files that the game saves chunks in, each with 32 by 32 of them.
 */
record Region(int x, int z) {
    static final Codec<Region> CODEC = RecordCodecBuilder.create(instance -> instance.group(
        Codec.INT.fieldOf("x").forGetter(Region::x),
        Codec.INT.fieldOf("z").forGetter(Region::z)
    ).apply(instance, Region::new));

    private static final Pattern FILE = Pattern.compile("r\\.(-?\\d{1,6})\\.(-?\\d{1,6})\\.mca");
    // A file starts with where each chunk is in it, then when each was last saved, in seconds
    private static final int CHUNKS = ChunkPos.REGION_SIZE * ChunkPos.REGION_SIZE;
    private static final int HEADER = 2 * CHUNKS * Integer.BYTES;

    /**
     * The folder that a dimension's region files are in.
     */
    static Path folder(ServerLevel level) {
        final var world = level.getServer().getWorldPath(LevelResource.ROOT);
        return DimensionType.getStorageFolder(level.dimension(), world).resolve("region");
    }

    /**
     * Finds every region in a folder, with the nearest to a position first.
     *
     * @param folder The folder of region files, which might not be there yet.
     * @param centre The position to sort them around.
     */
    static List<Region> in(Path folder, BlockPos centre) throws IOException {
        if (!Files.isDirectory(folder)) {
            return List.of();
        }

        final var nearest = Comparator.comparingDouble((Region region) -> region.middle().distSqr(centre))
            .thenComparing(Region::x)
            .thenComparing(Region::z);
        try (final var files = Files.list(folder)) {
            return files.flatMap(file -> parse(file.getFileName().toString()).stream()).sorted(nearest).toList();
        }
    }

    /**
     * Finds the region's chunks that were last saved at or after a time, going by its file's
     * header. It's accurate to the second.
     *
     * @param folder The folder of region files.
     * @param since The time to look from.
     * @return The chunks, as {@link ChunkPos#pack()} gives them, or none if the region's file isn't
     *     there, or is too short to have a header.
     */
    LongSet chunksSavedSince(Path folder, Instant since) throws IOException {
        final var file = folder.resolve("r." + x + "." + z + ".mca");
        if (!Files.exists(file)) {
            return LongSet.of();
        }
        final ByteBuffer header;
        try (final var stream = Files.newInputStream(file)) {
            header = ByteBuffer.wrap(stream.readNBytes(HEADER));
        }
        if (header.capacity() < HEADER) {
            return LongSet.of();
        }

        final var first = ChunkPos.minFromRegion(x, z);
        final var saved = new LongOpenHashSet();
        for (var i = 0; i < CHUNKS; i++) {
            final var isStored = header.getInt(i * Integer.BYTES) != 0;
            final long savedAt = Integer.toUnsignedLong(header.getInt((CHUNKS + i) * Integer.BYTES));
            if (isStored && savedAt >= since.getEpochSecond()) {
                saved.add(ChunkPos.pack(first.x() + i % ChunkPos.REGION_SIZE, first.z() + i / ChunkPos.REGION_SIZE));
            }
        }
        return saved;
    }

    private static Optional<Region> parse(String file) {
        final var matcher = FILE.matcher(file);
        if (!matcher.matches()) {
            return Optional.empty();
        }
        return Optional.of(new Region(Integer.parseInt(matcher.group(1)), Integer.parseInt(matcher.group(2))));
    }

    private BlockPos middle() {
        final var first = ChunkPos.minFromRegion(x, z);
        final var half = ChunkPos.REGION_SIZE / 2;
        return new ChunkPos(first.x() + half, first.z() + half).getWorldPosition();
    }
}
