package dev.seeruk.scry.connector.status;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import dev.seeruk.scry.connector.service.Formats;
import net.minecraft.resources.Identifier;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class StatusTest {
    private static final UUID ID = UUID.fromString("57eaf18c-29d5-3f89-8d99-61bdb8d74279");
    private static final String SKIN = "http://textures.minecraft.net/texture/1a4af718";

    @Test
    void writesWhereShownPlayersAreAndHowTheyreDoing() {
        final var place = new Status.Place(Identifier.withDefaultNamespace("overworld"), 1.5, 64, -2.25);
        final var stats = new Status.Stats(20, 20, 4, 7);
        final var player = new Status.PlayerStatus(
            ID, "SeerUK", 0x33d6b4, Optional.empty(), Optional.of(place), Optional.of(stats)
        );

        final var json = playerIn(status(player));

        assertEquals(ID.toString(), json.get("id").getAsString());
        assertEquals("SeerUK", json.get("name").getAsString());
        assertEquals("#33d6b4", json.get("colour").getAsString());
        assertEquals("minecraft:overworld", json.getAsJsonObject("place").get("dimension").getAsString());
        assertEquals(-2.25, json.getAsJsonObject("place").get("z").getAsDouble());
        assertEquals(4, json.getAsJsonObject("stats").get("absorption").getAsDouble());
        assertEquals(7, json.getAsJsonObject("stats").get("armour").getAsInt());
    }

    @Test
    void writesColoursWithLeadingZeros() {
        final var json = playerIn(status(player(Optional.empty())));

        assertEquals("#00000f", json.get("colour").getAsString());
    }

    @Test
    void leavesOutWhereHiddenPlayersAre() {
        final var json = playerIn(status(player(Optional.empty())));

        assertFalse(json.has("place"));
        assertFalse(json.has("stats"));
    }

    @Test
    void writesTheSkinFromTheProfilesTextures() {
        final var textures = base64("{\"textures\": {\"SKIN\": {\"url\": \"" + SKIN + "\"}}}");

        final var json = playerIn(status(player(Optional.of(textures))));

        assertEquals(SKIN, json.get("skin").getAsString());
    }

    @Test
    void leavesOutSkinsThatCannotBeRead() {
        for (final var textures : List.of(base64("{\"textures\": {}}"), base64("[]"), "not Base64!")) {
            final var json = playerIn(status(player(Optional.of(textures))));

            assertFalse(json.has("skin"), textures);
        }
    }

    @Test
    void leavesOutPlayersIfTheyreNotSent() {
        final var json = JsonParser.parseString(new Status(true, List.of(), Optional.empty()).toJson())
            .getAsJsonObject();

        assertTrue(json.get("running").getAsBoolean());
        assertFalse(json.has("players"));
    }

    @Test
    void saysWhichFormatItsIn() {
        final var json = JsonParser.parseString(Status.stopping().toJson()).getAsJsonObject();

        assertEquals(Formats.STATUS, json.get("format").getAsInt());
    }

    @Test
    void saysWhenTheServersStopping() {
        final var json = JsonParser.parseString(Status.stopping().toJson()).getAsJsonObject();

        assertFalse(json.get("running").getAsBoolean());
    }

    private static Status.PlayerStatus player(Optional<String> textures) {
        return new Status.PlayerStatus(ID, "SeerUK", 0x0f, textures, Optional.empty(), Optional.empty());
    }

    private static Status status(Status.PlayerStatus player) {
        return new Status(true, List.of(), Optional.of(List.of(player)));
    }

    private static JsonObject playerIn(Status status) {
        return JsonParser.parseString(status.toJson()).getAsJsonObject()
            .getAsJsonArray("players")
            .get(0)
            .getAsJsonObject();
    }

    private static String base64(String text) {
        return Base64.getEncoder().encodeToString(text.getBytes(StandardCharsets.UTF_8));
    }
}
