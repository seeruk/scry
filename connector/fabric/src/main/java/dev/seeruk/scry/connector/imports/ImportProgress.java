package dev.seeruk.scry.connector.imports;

import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import com.mojang.serialization.Codec;
import com.mojang.serialization.JsonOps;
import com.mojang.serialization.codecs.RecordCodecBuilder;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * How far an import has got.
 *
 * @param finished Whether everything's been imported.
 * @param regions The regions that have been imported so far, or none once it's finished.
 */
record ImportProgress(boolean finished, Set<Region> regions) {
    static final ImportProgress NONE = new ImportProgress(false, Set.of());
    static final ImportProgress FINISHED = new ImportProgress(true, Set.of());

    private static final Codec<ImportProgress> CODEC = RecordCodecBuilder.create(instance -> instance.group(
        Codec.BOOL.fieldOf("finished").forGetter(ImportProgress::finished),
        Region.CODEC.listOf().<Set<Region>>xmap(Set::copyOf, List::copyOf)
            .fieldOf("regions")
            .forGetter(ImportProgress::regions)
    ).apply(instance, ImportProgress::new));

    /**
     * Reads the progress in a file, or {@link #NONE} if it's not there.
     *
     * @throws IOException if it can't be read, or isn't valid
     */
    static ImportProgress read(Path file) throws IOException {
        if (!Files.exists(file)) {
            return NONE;
        }
        try {
            return CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString(Files.readString(file)))
                .getOrThrow(JsonParseException::new);
        } catch (JsonParseException e) {
            throw new IOException("Invalid progress in " + file, e);
        }
    }

    /**
     * Writes the progress to a file, replacing one that's already there once it's all written.
     */
    void write(Path file) throws IOException {
        Files.createDirectories(file.getParent());
        final var partial = file.resolveSibling(file.getFileName() + ".partial");
        Files.writeString(partial, CODEC.encodeStart(JsonOps.INSTANCE, this).getOrThrow().toString());
        // Swaps them in one go, so there's never a moment without a file
        Files.move(partial, file, StandardCopyOption.ATOMIC_MOVE);
    }

    ImportProgress with(Region region) {
        final var all = new HashSet<>(regions);
        all.add(region);
        return new ImportProgress(finished, Set.copyOf(all));
    }
}
