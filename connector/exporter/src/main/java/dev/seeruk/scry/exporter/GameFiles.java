package dev.seeruk.scry.exporter;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.IOException;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse.BodyHandlers;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

/**
 * Minecraft's own files, downloaded from Mojang, and kept in a folder so they're only downloaded
 * once. They can't come with Scry, so this is the only way it gets them.
 */
final class GameFiles {
    static final URI VERSIONS = URI.create("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json");

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(30)).build();
    private final URI versions;
    private final Path folder;

    /**
     * @param versions Where Mojang's list of versions is.
     * @param folder The folder to keep the files in.
     */
    GameFiles(URI versions, Path folder) {
        this.versions = versions;
        this.folder = folder;
    }

    /**
     * Downloads the client for a version of the game, and the libraries it needs, unless they've
     * already been downloaded. Jars that are damaged or incomplete are downloaded again.
     *
     * @return The jars, with the client first.
     */
    List<Path> download(String version) throws IOException, InterruptedException {
        final var details = details(version);
        final var jars = new ArrayList<Path>();

        final var client = details.getAsJsonObject("downloads").getAsJsonObject("client");
        jars.add(download(client, folder.resolve(version).resolve("client.jar")));

        for (final var element : details.getAsJsonArray("libraries")) {
            final var library = element.getAsJsonObject();
            // Only libraries for one operating system have rules, e.g. native ones. They can't be
            // relied on, as some systems don't have them (e.g. Linux on ARM).
            if (library.has("rules")) {
                continue;
            }
            final var artifact = library.getAsJsonObject("downloads").getAsJsonObject("artifact");
            jars.add(download(artifact, folder.resolve("libraries").resolve(artifact.get("path").getAsString())));
        }
        return jars;
    }

    // Says what to download for a version. It's kept too, so nothing's needed from Mojang once
    // everything's been downloaded.
    private JsonObject details(String version) throws IOException, InterruptedException {
        final var file = folder.resolve(version).resolve("version.json");
        if (!Files.exists(file)) {
            download(find(version), file);
        }
        return JsonParser.parseString(Files.readString(file)).getAsJsonObject();
    }

    private JsonObject find(String version) throws IOException, InterruptedException {
        final var response = http.send(HttpRequest.newBuilder(versions).build(), BodyHandlers.ofString());
        checkStatus(versions, response.statusCode());
        for (final var element : JsonParser.parseString(response.body()).getAsJsonObject().getAsJsonArray("versions")) {
            final var candidate = element.getAsJsonObject();
            if (candidate.get("id").getAsString().equals(version)) {
                return candidate;
            }
        }
        throw new IOException("Mojang doesn't have a version of Minecraft called " + version);
    }

    private Path download(JsonObject download, Path file) throws IOException, InterruptedException {
        final var sha1 = download.get("sha1").getAsString();
        if (Files.exists(file) && sha1(file).equals(sha1)) {
            return file;
        }

        final var uri = URI.create(download.get("url").getAsString());
        System.out.println("Downloading " + uri);
        Files.createDirectories(file.getParent());
        // Only moved into place once it's complete, so a download that's cut short is never used
        final var partial = file.resolveSibling(file.getFileName() + ".partial");
        final var replacing = BodyHandlers.ofFile(
            partial, StandardOpenOption.CREATE, StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING
        );
        final var response = http.send(HttpRequest.newBuilder(uri).build(), replacing);
        checkStatus(uri, response.statusCode());
        if (!sha1(partial).equals(sha1)) {
            Files.delete(partial);
            throw new IOException(uri + " isn't the file Mojang said it'd be");
        }
        return Files.move(partial, file, StandardCopyOption.REPLACE_EXISTING);
    }

    private static void checkStatus(URI uri, int status) throws IOException {
        if (status != 200) {
            throw new IOException("Couldn't download " + uri + " (status " + status + ")");
        }
    }

    private static String sha1(Path file) throws IOException {
        try {
            final var digest = MessageDigest.getInstance("SHA-1");
            try (final var in = new DigestInputStream(Files.newInputStream(file), digest)) {
                in.transferTo(OutputStream.nullOutputStream());
            }
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError("Every version of Java has SHA-1", e);
        }
    }
}
