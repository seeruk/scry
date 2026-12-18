package dev.seeruk.scry.connector.config;

import dev.seeruk.scry.connector.world.MapKind;
import net.minecraft.resources.Identifier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class ConfigFilesTest {
    @TempDir
    private Path folder;

    @Test
    void usesTheDefaultsWithoutAnySettings() {
        assertEquals(Optional.empty(), ConfigFiles.load(folder).service().address());
    }

    @Test
    void leavesTheEulaForTheOwnerToAccept() throws IOException {
        assertFalse(ConfigFiles.load(folder).assetPack().eulaAccepted());

        writeSettings("asset_pack:\n  accept_minecraft_eula: true\n  resource_packs: [a.zip, b.zip]\n");

        assertEquals(
            new ConnectorConfig.AssetPack(true, List.of("a.zip", "b.zip")), ConfigFiles.load(folder).assetPack()
        );
    }

    @Test
    void hasMapsOfEveryDimensionByDefault() {
        final var maps = ConfigFiles.load(folder).maps();

        final var ids = maps.stream().map(ConnectorConfig.MapSettings::id).toList();
        assertEquals(List.of("overworld", "nether", "end"), ids);
        assertEquals(MapKind.CAVE, maps.get(1).kind());
        assertEquals(Optional.empty(), maps.get(1).cutAbove());
    }

    @Test
    void failsWithMapsThatHaveTheSameId() throws IOException {
        final var map = "{id: caves, name: Caves, dimension: 'minecraft:overworld', kind: cave}";
        writeSettings("maps: [" + map + ", " + map + "]\n");

        final var error = assertThrows(ConfigException.class, () -> ConfigFiles.load(folder));
        assertTrue(error.getMessage().contains("more than one map with the ID 'caves'"), error.getMessage());
    }

    @Test
    void failsWithAMapIdThatCannotBeUsed() throws IOException {
        writeSettings("maps: [{id: The/Caves, name: Caves, dimension: 'minecraft:overworld', kind: cave}]\n");

        final var error = assertThrows(ConfigException.class, () -> ConfigFiles.load(folder));
        assertTrue(error.getMessage().contains("'The/Caves'"), error.getMessage());
    }

    @Test
    void namesDimensions() throws IOException {
        writeSettings("dimensions: [{id: 'aether:the_aether', name: The Aether}]\n");

        final var dimension = new ConnectorConfig.DimensionSettings(
            Identifier.fromNamespaceAndPath("aether", "the_aether"), "The Aether"
        );
        assertEquals(List.of(dimension), ConfigFiles.load(folder).dimensions());
    }

    @Test
    void failsWithADimensionNamedTwice() throws IOException {
        writeSettings("dimensions: [{id: 'aether:the_aether', name: A}, {id: 'aether:the_aether', name: B}]\n");

        final var error = assertThrows(ConfigException.class, () -> ConfigFiles.load(folder));
        assertTrue(error.getMessage().contains("'aether:the_aether' is named more than once"), error.getMessage());
    }

    @Test
    void failsWithADimensionWithNoName() throws IOException {
        writeSettings("dimensions: [{id: 'aether:the_aether', name: ''}]\n");

        final var error = assertThrows(ConfigException.class, () -> ConfigFiles.load(folder));
        assertTrue(error.getMessage().contains("name can't be empty"), error.getMessage());
    }

    @Test
    void writesTheDefaultsForOwnersToRead() {
        ConfigFiles.load(folder);

        assertTrue(Files.exists(folder.resolve(ConfigFiles.DEFAULTS)), "Didn't write the defaults");
    }

    @Test
    void putsSettingsOverTheDefaults() throws IOException {
        final var defaults = ConfigFiles.load(folder);
        writeSettings("service:\n  address: https://map.example.com\n  world: one\n  key: secret\n");

        final var config = ConfigFiles.load(folder);
        assertEquals(Optional.of(URI.create("https://map.example.com")), config.service().address());
        assertEquals("one", config.service().world());
        assertEquals("secret", config.service().key());
        assertEquals(defaults.imports(), config.imports());
        assertEquals(defaults.changes(), config.changes());
    }

    @Test
    void sendsTheStatusEverySecondWithPlayersByDefault() {
        final var config = ConfigFiles.load(folder);

        assertEquals(Duration.ofSeconds(1), config.status().betweenSends());
        assertEquals(new ConnectorConfig.Players(true, true), config.players());
    }

    @Test
    void readsSecondsBetweenStatusesToTheMillisecond() throws IOException {
        writeSettings("status:\n  seconds_between_sends: 0.25\n");

        assertEquals(Duration.ofMillis(250), ConfigFiles.load(folder).status().betweenSends());
    }

    @Test
    void failsWithStatusesTooOftenForTheService() throws IOException {
        writeSettings("status:\n  seconds_between_sends: 0.1\n");

        assertThrows(ConfigException.class, () -> ConfigFiles.load(folder));
    }

    @Test
    void failsWithAnAddressThatCannotBeUsed() throws IOException {
        final var addresses = List.of(
            "localhost:8080",
            "http://scry_service:8080",
            "http://localhost:99999",
            "http://localhost:8080/?map=1"
        );
        for (final var address : addresses) {
            writeSettings("service:\n  address: " + address + "\n  world: one\n  key: secret\n");

            assertThrows(ConfigException.class, () -> ConfigFiles.load(folder), address);
        }
    }

    @Test
    void failsWithAnAddressButNoKey() throws IOException {
        writeSettings("service:\n  address: http://localhost:8080\n  world: one\n");

        assertThrows(ConfigException.class, () -> ConfigFiles.load(folder));
    }

    @Test
    void failsWithAnAddressButNoWorld() throws IOException {
        writeSettings("service:\n  address: http://localhost:8080\n  key: secret\n");

        assertThrows(ConfigException.class, () -> ConfigFiles.load(folder));
    }

    @Test
    void failsWithAWorldThatCannotBeInAnAddress() throws IOException {
        writeSettings("service:\n  address: http://localhost:8080\n  world: ../one\n  key: secret\n");

        assertThrows(ConfigException.class, () -> ConfigFiles.load(folder));
    }

    @Test
    void failsWithAKeyThatCannotBeSent() throws IOException {
        for (final var key : List.of("schlüssel", "two words", "\"new line\\n\"")) {
            writeSettings("service:\n  address: http://localhost:8080\n  world: one\n  key: " + key + "\n");

            assertThrows(ConfigException.class, () -> ConfigFiles.load(folder), key);
        }
    }

    @Test
    void keepsTheKeyOutOfErrors() throws IOException {
        final var mistakes = List.of(
            "service:\n  key: 12345\n",
            "service:\n  key: 12345ü\n",
            "service:\n  key: \"12345\" x\n",
            "service:\n  key: *12345\n",
            "service:\n  key: !12345 x\n",
            "service:\n  key:12345\n",
            "service:\n  address:http://localhost:8080\n  key:12345\n",
            "service:\n  - key: 12345\n"
        );
        for (final var mistake : mistakes) {
            writeSettings(mistake);

            final var error = assertThrows(ConfigException.class, () -> ConfigFiles.load(folder), mistake);
            final var log = new StringWriter();
            error.printStackTrace(new PrintWriter(log));
            assertFalse(log.toString().contains("12345"), log.toString());
        }
    }

    @Test
    void keepsTheKeyOutOfItsText() throws IOException {
        writeSettings("service:\n  address: http://localhost:8080\n  world: one\n  key: secret\n");

        assertFalse(ConfigFiles.load(folder).toString().contains("secret"));
    }

    private void writeSettings(String settings) throws IOException {
        Files.writeString(folder.resolve(ConfigFiles.SETTINGS), settings);
    }
}
