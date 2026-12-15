package dev.seeruk.scry.connector.looks;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.core.Holder;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.attribute.EnvironmentAttributeSystem;
import net.minecraft.world.attribute.EnvironmentAttributes;
import net.minecraft.world.clock.ClockInstance;
import net.minecraft.world.clock.ClockManager;
import net.minecraft.world.clock.WorldClock;
import net.minecraft.world.level.dimension.DimensionType;
import org.joml.Vector3fc;

import java.util.Optional;

/**
 * How a dimension is lit, from the game's environment attributes.
 *
 * @param blockLightColour The colour of light from blocks, as {@code 0xRRGGBB}.
 * @param day How daylight changes through the day, unless it's always the same, e.g. in the Nether.
 */
public record Lighting(int blockLightColour, Optional<Day> day) {
    /**
     * How strong daylight is through a day, and its colour, at {@link #SAMPLES} times spread evenly
     * through it, from its start.
     *
     * @param clock The clock that the day follows.
     * @param ticks How long the day is, in the clock's ticks.
     * @param strengths How strong daylight is at each time, from 0 to 1.
     * @param colours Daylight's colour at each time, as {@code 0xRRGGBB}.
     */
    public record Day(Identifier clock, int ticks, float[] strengths, int[] colours) {
        static final int SAMPLES = 240;
    }

    /**
     * Reads how a dimension is lit.
     */
    public static Lighting of(ServerLevel level) {
        final var type = level.dimensionType();
        final var blockLight = EnvironmentAttributeSystem.builder().addConstantLayer(type.attributes()).build()
            .getDimensionValue(EnvironmentAttributes.BLOCK_LIGHT_TINT);
        return new Lighting(rgb(blockLight), day(type));
    }

    private static Optional<Day> day(DimensionType type) {
        if (type.hasFixedTime() || type.defaultClock().isEmpty()) {
            return Optional.empty();
        }
        final var clock = type.defaultClock().get();
        final var ticks = dayTicks(type, clock);
        if (ticks.isEmpty()) {
            return Optional.empty();
        }

        final var time = new SampledTime();
        final var builder = EnvironmentAttributeSystem.builder().addConstantLayer(type.attributes());
        type.timelines().forEach(timeline -> builder.addTimelineLayer(timeline, time));
        final var attributes = builder.build();

        final var strengths = new float[Day.SAMPLES];
        final var colours = new int[Day.SAMPLES];
        for (var i = 0; i < Day.SAMPLES; i++) {
            time.ticks = (long) i * ticks.get() / Day.SAMPLES;
            attributes.invalidateTickCache();
            strengths[i] = attributes.getDimensionValue(EnvironmentAttributes.SKY_LIGHT_FACTOR);
            colours[i] = rgb(attributes.getDimensionValue(EnvironmentAttributes.SKY_LIGHT_COLOR));
        }
        return Optional.of(new Day(clock.unwrapKey().orElseThrow().identifier(), ticks.get(), strengths, colours));
    }

    // The longest of the periods that daylight changes over, on the dimension's clock
    private static Optional<Integer> dayTicks(DimensionType type, Holder<WorldClock> clock) {
        return type.timelines().stream()
            .map(Holder::value)
            .filter(timeline -> timeline.clock().equals(clock))
            .filter(timeline -> timeline.attributes().contains(EnvironmentAttributes.SKY_LIGHT_FACTOR)
                || timeline.attributes().contains(EnvironmentAttributes.SKY_LIGHT_COLOR))
            .flatMap(timeline -> timeline.periodTicks().stream())
            .max(Integer::compare);
    }

    private static int rgb(Vector3fc colour) {
        return channel(colour.x()) << 16 | channel(colour.y()) << 8 | channel(colour.z());
    }

    private static int channel(float value) {
        return Math.clamp(Math.round(value * 255), 0, 255);
    }

    /**
     * Writes it as JSON, with colours as {@code #rrggbb}.
     */
    public JsonObject toJson() {
        final var json = new JsonObject();
        json.addProperty("block_light_colour", hex(blockLightColour));
        day.ifPresent(day -> {
            final var strengths = new JsonArray();
            final var colours = new JsonArray();
            for (var i = 0; i < Day.SAMPLES; i++) {
                strengths.add(day.strengths()[i]);
                colours.add(hex(day.colours()[i]));
            }
            final var dayJson = new JsonObject();
            dayJson.addProperty("clock", day.clock().toString());
            dayJson.addProperty("ticks", day.ticks());
            dayJson.add("strengths", strengths);
            dayJson.add("colours", colours);
            json.add("day", dayJson);
        });
        return json;
    }

    private static String hex(int rgb) {
        return String.format("#%06x", rgb);
    }

    // Every clock's time, as the samples go through the day
    private static final class SampledTime implements ClockManager, ClockInstance {
        private long ticks;

        @Override
        public ClockInstance getInstance(Holder<WorldClock> clock) {
            return this;
        }

        @Override
        public long totalTicks() {
            return ticks;
        }

        @Override
        public float partialTick() {
            return 0;
        }

        @Override
        public float rate() {
            return 1;
        }

        @Override
        public boolean isPaused() {
            return false;
        }
    }
}
