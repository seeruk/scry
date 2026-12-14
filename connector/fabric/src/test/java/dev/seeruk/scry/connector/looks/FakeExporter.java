package dev.seeruk.scry.connector.looks;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.jar.Attributes;
import java.util.jar.JarEntry;
import java.util.jar.JarOutputStream;
import java.util.jar.Manifest;

/**
 * Stands in for the asset exporter, which needs the game's files. It writes the arguments it's
 * given as the asset pack, or fails if one of them has "broken" in it.
 */
public final class FakeExporter {
    private FakeExporter() {}

    public static void main(String[] args) throws IOException {
        if (String.join(" ", args).contains("broken")) {
            System.err.println("It's broken");
            System.exit(1);
        }
        Files.write(Path.of(args[args.length - 1]), List.of(args));
    }

    /**
     * Makes a jar that runs this.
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
            final var jar = new JarOutputStream(bytes, manifest);
            final var code = FakeExporter.class.getClassLoader().getResourceAsStream(path)
        ) {
            jar.putNextEntry(new JarEntry(path));
            code.transferTo(jar);
        }
        return bytes.toByteArray();
    }
}
