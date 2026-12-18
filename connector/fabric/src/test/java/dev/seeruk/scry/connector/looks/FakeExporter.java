package dev.seeruk.scry.connector.looks;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.jar.Attributes;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;
import java.util.jar.JarOutputStream;
import java.util.jar.Manifest;

/**
 * Stands in for the asset exporter, which needs the game's files. It writes the arguments it's
 * given as the asset pack, or fails if one of them has "broken" in it.
 */
public final class FakeExporter {
    // Entries are written with the time they're made unless they're given one, which would make a
    // version's jar differ each time it's made, so it'd count as another exporter
    private static final long ENTRY_TIME = Instant.parse("2026-01-01T00:00:00Z").toEpochMilli();

    private FakeExporter() {}

    public static void main(String[] args) throws IOException {
        if (String.join(" ", args).contains("broken")) {
            System.err.println("It's broken");
            System.exit(1);
        }
        Files.write(Path.of(args[args.length - 1]), List.of(args));
    }

    /**
     * Makes a jar that runs this, which is the same each time for the same version.
     *
     * @param version Makes the jar different from other versions'.
     */
    static byte[] jar(String version) throws IOException {
        final var manifest = new Manifest();
        manifest.getMainAttributes().put(Attributes.Name.MANIFEST_VERSION, "1.0");
        manifest.getMainAttributes().put(Attributes.Name.MAIN_CLASS, FakeExporter.class.getName());
        manifest.getMainAttributes().put(Attributes.Name.IMPLEMENTATION_VERSION, version);

        final var bytes = new ByteArrayOutputStream();
        final var path = FakeExporter.class.getName().replace('.', '/') + ".class";
        try (
            final var jar = new JarOutputStream(bytes);
            final var code = FakeExporter.class.getClassLoader().getResourceAsStream(path)
        ) {
            jar.putNextEntry(entry(JarFile.MANIFEST_NAME));
            manifest.write(jar);
            jar.putNextEntry(entry(path));
            code.transferTo(jar);
        }
        return bytes.toByteArray();
    }

    private static JarEntry entry(String name) {
        final var entry = new JarEntry(name);
        entry.setTime(ENTRY_TIME);
        return entry;
    }
}
