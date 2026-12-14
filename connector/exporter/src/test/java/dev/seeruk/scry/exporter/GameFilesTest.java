package dev.seeruk.scry.exporter;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class GameFilesTest {
    // Stands in for Mojang, with a made-up version that has two libraries, one only for Macs

    @TempDir
    private Path folder;

    private final Map<String, String> files = new HashMap<>();
    private final List<String> requests = new ArrayList<>();
    private HttpServer mojang;
    private GameFiles gameFiles;

    @BeforeEach
    void startMojang() throws Exception {
        mojang = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        mojang.createContext("/", exchange -> {
            final var path = exchange.getRequestURI().getPath();
            requests.add(path);
            final var content = files.get(path);
            final var body = content == null ? new byte[0] : content.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(content == null ? 404 : 200, body.length == 0 ? -1 : body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        mojang.start();

        files.put("/client.jar", "the client");
        files.put("/library.jar", "a library");
        files.put("/mac.jar", "a library for Macs");
        files.put("/1.0.json", """
            {
              "downloads": {"client": %s},
              "libraries": [
                {"downloads": {"artifact": %s}},
                {"downloads": {"artifact": %s}, "rules": [{"action": "allow", "os": {"name": "osx"}}]}
              ]
            }
            """.formatted(download("/client.jar"), download("/library.jar"), download("/mac.jar")));
        files.put("/versions.json", """
            {"versions": [{"id": "1.0", "url": "%s", "sha1": "%s"}]}
            """.formatted(url("/1.0.json"), sha1(files.get("/1.0.json"))));
        gameFiles = new GameFiles(URI.create(url("/versions.json")), folder);
    }

    @AfterEach
    void stopMojang() {
        mojang.stop(0);
    }

    @Test
    void downloadsTheClientAndLibrariesForEverySystem() throws Exception {
        final var jars = gameFiles.download("1.0");

        assertEquals(List.of("the client", "a library"), contents(jars));
        assertFalse(requests.contains("/mac.jar"));
    }

    @Test
    void downloadsEverythingOnlyOnce() throws Exception {
        gameFiles.download("1.0");
        requests.clear();

        assertEquals(List.of("the client", "a library"), contents(gameFiles.download("1.0")));
        assertTrue(requests.isEmpty());
    }

    @Test
    void replacesDamagedFiles() throws Exception {
        final var jars = gameFiles.download("1.0");
        Files.writeString(jars.getFirst(), "half of the cl");

        assertEquals("the client", contents(gameFiles.download("1.0")).getFirst());
    }

    @Test
    void replacesWhatsLeftOfAnUnfinishedDownload() throws Exception {
        Files.createDirectories(folder.resolve("1.0"));
        Files.writeString(folder.resolve("1.0/client.jar.partial"), "something longer than the client");

        assertEquals("the client", contents(gameFiles.download("1.0")).getFirst());
    }

    @Test
    void refusesFilesThatArentWhatMojangSaid() {
        files.put("/client.jar", "something else");

        assertThrows(IOException.class, () -> gameFiles.download("1.0"));
        assertFalse(Files.exists(folder.resolve("1.0/client.jar")));
    }

    @Test
    void refusesVersionsThatDontExist() {
        assertThrows(IOException.class, () -> gameFiles.download("2.0"));
    }

    private static List<String> contents(List<Path> jars) throws IOException {
        final var contents = new ArrayList<String>();
        for (final var jar : jars) {
            contents.add(Files.readString(jar));
        }
        return contents;
    }

    private String download(String path) throws Exception {
        return """
            {"path": "%s", "url": "%s", "sha1": "%s"}
            """.formatted(path.substring(1), url(path), sha1(files.get(path)));
    }

    private String url(String path) {
        return "http://localhost:" + mojang.getAddress().getPort() + path;
    }

    private static String sha1(String content) throws Exception {
        final var digest = MessageDigest.getInstance("SHA-1").digest(content.getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(digest);
    }
}
