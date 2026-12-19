package dev.seeruk.scry.connector.layers;

import com.google.gson.JsonParser;
import dev.seeruk.scry.api.Area;
import dev.seeruk.scry.api.Layer;
import dev.seeruk.scry.api.Rectangle;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;

public class LayerMessageTest {
    // The example in docs/layer-format.md, which the service's own test reads too
    private static final String EXAMPLE = """
        {
          "format": 1,
          "layers": [
            {
              "id": "seers-resource-zones:zones",
              "name": "Resource zones",
              "colour": "#e8801a",
              "areas": [
                {
                  "dimension": "minecraft:overworld",
                  "name": "Resource zone",
                  "description": "Reset at the start of each month",
                  "rectangles": [[-160, -96, -1, 31], [0, -96, 47, -33]]
                }
              ]
            }
          ]
        }""";

    private static final Layer ZONES = new Layer("seers-resource-zones:zones", "Resource zones", List.of(
        new Area("minecraft:overworld", "Resource zone", List.of(
            new Rectangle(-160, -96, -1, 31), new Rectangle(0, -96, 47, -33)
        )).withDescription("Reset at the start of each month")
    )).withColour(0xe8801a);

    @Test
    void writesTheDocsExample() {
        final var written = LayerMessage.write(List.of(ZONES), Set.of("minecraft:overworld"), List.of());

        assertEquals(JsonParser.parseString(EXAMPLE), JsonParser.parseString(written));
    }

    @Test
    void leavesOutAreasInADimensionWithNoMap() {
        final var written = LayerMessage.write(List.of(ZONES), Set.of("minecraft:the_nether"), List.of());

        assertEquals(
            JsonParser.parseString("""
                {"format":1,"layers":[{"id":"seers-resource-zones:zones","name":"Resource zones",\
                "colour":"#e8801a","areas":[]}]}"""),
            JsonParser.parseString(written)
        );
    }

    @Test
    void leavesOutHiddenLayers() {
        final var claims = new Layer("claims:towns", "Towns", List.of());

        final var written = LayerMessage.write(
            List.of(ZONES, claims), Set.of("minecraft:overworld"), List.of("seers-resource-zones:zones")
        );

        assertEquals(
            JsonParser.parseString("""
                {"format":1,"layers":[{"id":"claims:towns","name":"Towns","areas":[]}]}"""),
            JsonParser.parseString(written)
        );
    }

    @Test
    void writesColoursWithSixDigits() {
        final var layer = new Layer("mod:dark", "Dark", List.of()).withColour(0x00000f);

        final var written = LayerMessage.write(List.of(layer), Set.of(), List.of());

        assertEquals("#00000f", JsonParser.parseString(written).getAsJsonObject()
            .getAsJsonArray("layers").get(0).getAsJsonObject().get("colour").getAsString());
    }
}
