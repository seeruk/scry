package dev.seeruk.scry.connector.looks;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.mojang.serialization.JsonOps;
import dev.seeruk.scry.connector.service.Formats;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.RegistryOps;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.BiomeSpecialEffects.GrassColorModifier;

/**
 * Writes how a server's biomes look as JSON, in the format that {@code docs/asset-pack.md} has.
 */
final class BiomeLooks {
    private BiomeLooks() {}

    /**
     * Writes every biome that the server has, including any from data packs.
     */
    static String write(HolderLookup.Provider registries) {
        final var ops = registries.createSerializationContext(JsonOps.INSTANCE);
        final var biomes = new JsonObject();
        registries.lookupOrThrow(Registries.BIOME).listElements().forEach(biome ->
            biomes.add(biome.key().identifier().toString(), look(biome.value(), ops)));

        final var json = new JsonObject();
        json.addProperty("format", Formats.BIOMES);
        json.add("biomes", biomes);
        return json.toString();
    }

    private static JsonObject look(Biome biome, RegistryOps<JsonElement> ops) {
        final var effects = biome.getSpecialEffects();
        final var look = new JsonObject();
        look.addProperty("temperature", biome.getBaseTemperature());
        look.addProperty("downfall", downfall(biome, ops));
        look.addProperty("water", hex(effects.waterColor()));
        effects.grassColorOverride().ifPresent(colour -> look.addProperty("grass", hex(colour)));
        effects.foliageColorOverride().ifPresent(colour -> look.addProperty("foliage", hex(colour)));
        effects.dryFoliageColorOverride().ifPresent(colour -> look.addProperty("dryFoliage", hex(colour)));
        if (effects.grassColorModifier() != GrassColorModifier.NONE) {
            look.addProperty("grassModifier", effects.grassColorModifier().getSerializedName());
        }
        return look;
    }

    // The game only gives this away when it's sending the biome to a player
    private static float downfall(Biome biome, RegistryOps<JsonElement> ops) {
        return Biome.NETWORK_CODEC.encodeStart(ops, biome).getOrThrow().getAsJsonObject().get("downfall").getAsFloat();
    }

    // Colours can have their alpha set too, which isn't part of how they're written
    private static String hex(int colour) {
        return String.format("#%06x", colour & 0xFFFFFF);
    }
}
