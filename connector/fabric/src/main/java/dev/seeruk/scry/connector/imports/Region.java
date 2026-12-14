package dev.seeruk.scry.connector.imports;

import com.mojang.serialization.Codec;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.ChunkPos;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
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
