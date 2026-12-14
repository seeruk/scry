package dev.seeruk.scry.exporter.pack;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;

import javax.imageio.ImageIO;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.util.TreeMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Writes asset packs as zip files.
 */
public final class AssetPackWriter {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();

    // Zips can't go back further than this. Giving every file the same time means that the same
    // pack is always the same file.
    private static final LocalDateTime FILE_TIME = LocalDateTime.of(1980, 1, 1, 0, 0);

    private AssetPackWriter() {}

    /**
     * Writes a pack, replacing one that's already there once the new one's finished.
     */
    public static void write(AssetPack pack, Path file) throws IOException {
        final var target = file.toAbsolutePath();
        Files.createDirectories(target.getParent());
        final var partial = target.resolveSibling(target.getFileName() + ".partial");
        try (final var zip = new ZipOutputStream(Files.newOutputStream(partial))) {
            writeJson(zip, "pack.json", pack.details());
            writeJson(zip, "blocks.json", pack.blocks());
            for (final var image : new TreeMap<>(pack.images()).entrySet()) {
                startFile(zip, image.getKey());
                ImageIO.write(image.getValue(), "png", zip);
            }
        }
        Files.move(partial, target, StandardCopyOption.REPLACE_EXISTING);
    }

    private static void writeJson(ZipOutputStream zip, String path, Object value) throws IOException {
        startFile(zip, path);
        final var writer = new OutputStreamWriter(zip, StandardCharsets.UTF_8);
        GSON.toJson(value, writer);
        writer.flush();
    }

    private static void startFile(ZipOutputStream zip, String path) throws IOException {
        final var entry = new ZipEntry(path);
        entry.setTimeLocal(FILE_TIME);
        zip.putNextEntry(entry);
    }
}
