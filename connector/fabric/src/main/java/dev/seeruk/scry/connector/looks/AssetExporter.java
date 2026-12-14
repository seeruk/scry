package dev.seeruk.scry.connector.looks;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

/**
 * Makes asset packs with the asset exporter, which comes with the connector. It runs as a process
 * of its own, so that it doesn't use any of the server's heap.
 */
final class AssetExporter {
    private static final Logger LOGGER = LoggerFactory.getLogger(AssetExporter.class);

    private final byte[] exporter;
    private final Path folder;
    private final List<Path> resourcePacks;

    /**
     * @param exporter The asset exporter's jar.
     * @param folder The folder to keep the asset pack in, along with everything it's made from.
     * @param resourcePacks The resource packs to use, with the top one first.
     */
    AssetExporter(byte[] exporter, Path folder, List<Path> resourcePacks) {
        this.exporter = exporter;
        this.folder = folder;
        this.resourcePacks = resourcePacks;
    }

    /**
     * Returns the asset exporter that comes with the connector.
     */
    static byte[] bundled() throws IOException {
        try (final var jar = AssetExporter.class.getResourceAsStream("/scry/asset-exporter.jar")) {
            return jar.readAllBytes();
        }
    }

    /**
     * Makes the asset pack, unless the last one was made from the same things. The Minecraft EULA
     * has to have been accepted first, as this downloads the game from Mojang.
     *
     * @return The asset pack.
     * @throws IOException if it can't be made
     */
    Path export() throws IOException, InterruptedException {
        for (final var resourcePack : resourcePacks) {
            if (!Files.isRegularFile(resourcePack)) {
                throw new IOException("there's no resource pack at " + resourcePack);
            }
        }

        final var pack = folder.resolve("asset-pack-" + hashOfInputs() + ".zip");
        if (Files.exists(pack)) {
            return pack;
        }

        LOGGER.info("Making an asset pack from the game's files, which can take a few minutes the first time");
        Files.createDirectories(folder);
        run(pack);
        deleteOtherPacks(pack);
        return pack;
    }

    // The asset exporter only works with one version of the game, so its jar covers that too
    private String hashOfInputs() throws IOException {
        try {
            final var hash = MessageDigest.getInstance("SHA-256");
            hash.update(exporter);
            for (final var resourcePack : resourcePacks) {
                // The asset pack has their names in it
                hash.update(resourcePack.getFileName().toString().getBytes());
                try (final var out = new DigestOutputStream(OutputStream.nullOutputStream(), hash)) {
                    Files.copy(resourcePack, out);
                }
            }
            return HexFormat.of().formatHex(hash.digest(), 0, 8);
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError("Every version of Java has SHA-256", e);
        }
    }

    private void run(Path pack) throws IOException, InterruptedException {
        final var jar = Files.write(folder.resolve("asset-exporter.jar"), exporter);
        final var log = folder.resolve("asset-exporter.log");
        final var process = new ProcessBuilder(command(jar, pack))
            .redirectErrorStream(true)
            .redirectOutput(log.toFile())
            .start();
        try {
            if (process.waitFor() != 0) {
                throw new IOException("the asset exporter failed: " + new String(Files.readAllBytes(log)).strip());
            }
        } finally {
            // Only does anything if this was interrupted
            process.destroy();
        }
    }

    private List<String> command(Path jar, Path pack) {
        final var command = new ArrayList<>(List.of(
            Path.of(System.getProperty("java.home"), "bin", "java").toString(),
            // Takes a few seconds longer, to leave most of the machine to the server
            "-XX:ActiveProcessorCount=1", "-XX:TieredStopAtLevel=1", "-XX:+UseSerialGC", "-Xms64m", "-Xmx1g",
            "-jar", jar.toString(),
            "--accept-eula",
            "--game-files", folder.resolve("game-files").toString()
        ));
        for (final var resourcePack : resourcePacks) {
            command.add("--resource-pack");
            command.add(resourcePack.toString());
        }
        command.add(pack.toString());
        return command;
    }

    private void deleteOtherPacks(Path pack) throws IOException {
        try (final var packs = Files.newDirectoryStream(folder, "asset-pack-*.zip")) {
            for (final var other : packs) {
                if (!other.equals(pack)) {
                    Files.delete(other);
                }
            }
        }
    }
}
