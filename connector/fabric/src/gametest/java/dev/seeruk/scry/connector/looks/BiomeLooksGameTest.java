package dev.seeruk.scry.connector.looks;

import com.google.gson.JsonParser;
import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.core.registries.Registries;
import net.minecraft.gametest.framework.GameTestHelper;

public class BiomeLooksGameTest {
    @GameTest
    public void writesEveryBiome(GameTestHelper helper) {
        final var registries = helper.getLevel().registryAccess();

        final var biomes = JsonParser.parseString(BiomeLooks.write(registries))
            .getAsJsonObject().getAsJsonObject("biomes");

        final var count = registries.lookupOrThrow(Registries.BIOME).listElements().count();
        helper.assertValueEqual((long) biomes.size(), count, "biomes");
        // One with colours from its climate, and one that has some of its own
        helper.assertValueEqual(
            biomes.get("minecraft:plains").toString(),
            "{\"temperature\":0.8,\"downfall\":0.4,\"water\":\"#3f76e4\"}",
            "plains"
        );
        helper.assertValueEqual(
            biomes.getAsJsonObject("minecraft:swamp").get("grassModifier").getAsString(), "swamp", "swamp's grass"
        );
        helper.assertValueEqual(
            biomes.getAsJsonObject("minecraft:swamp").get("foliage").getAsString(), "#6a7039", "swamp's leaves"
        );
        helper.succeed();
    }
}
