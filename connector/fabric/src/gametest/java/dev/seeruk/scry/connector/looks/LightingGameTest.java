package dev.seeruk.scry.connector.looks;

import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.world.level.Level;

public class LightingGameTest {
    @GameTest
    public void dimsDaylightAtNightInTheOverworld(GameTestHelper helper) {
        final var day = Lighting.of(helper.getLevel().getServer().overworld()).day().orElseThrow();

        helper.assertValueEqual(day.clock().toString(), "minecraft:overworld", "clock");
        helper.assertValueEqual(day.ticks(), 24000, "ticks");
        final var strengths = day.strengths();
        helper.assertValueEqual(max(strengths), 1f, "brightest");
        helper.assertTrue(min(strengths) < 0.3f, "Darkest is " + min(strengths));
        // Noon is a quarter of the way through, and midnight three quarters
        helper.assertValueEqual(day.colours()[Lighting.Day.SAMPLES / 4], 0xffffff, "noon's colour");
        helper.assertValueEqual(day.colours()[Lighting.Day.SAMPLES * 3 / 4], 0x7a7aff, "midnight's colour");
        helper.succeed();
    }

    @GameTest
    public void hasNoDayInTheNether(GameTestHelper helper) {
        final var lighting = Lighting.of(helper.getLevel().getServer().getLevel(Level.NETHER));

        helper.assertTrue(lighting.day().isEmpty(), "Has a day");
        helper.assertValueEqual(lighting.blockLightColour(), 0xffd88c, "block light");
        helper.succeed();
    }

    private static float max(float[] values) {
        var max = values[0];
        for (final var value : values) {
            max = Math.max(max, value);
        }
        return max;
    }

    private static float min(float[] values) {
        var min = values[0];
        for (final var value : values) {
            min = Math.min(min, value);
        }
        return min;
    }
}
