package dev.seeruk.scry.connector.status;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.mojang.authlib.properties.Property;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.service.Formats;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.Identifier;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.util.ARGB;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * What's live on the server, as it's sent to the service. It's read on the server's main thread,
 * so it only has copies of what's needed, and written as JSON on another.
 *
 * @param running Whether the server's running, which it isn't once it's stopping.
 * @param clocks The time on each of the server's clocks.
 * @param players The players who can be shown, unless players aren't sent at all.
 */
public record Status(boolean running, List<ClockTime> clocks, Optional<List<PlayerStatus>> players) {
    // How bright the game's locator bar makes the colours it picks for players
    private static final float LOCATOR_BAR_BRIGHTNESS = 0.9f;
    private static final Gson GSON = new Gson();

    /**
     * A clock's time.
     *
     * @param id The clock's ID, e.g. {@code minecraft:overworld}.
     * @param ticks How many ticks it's been going for.
     * @param ticksPerSecond How fast it's going, which is 0 when it's stopped.
     */
    public record ClockTime(String id, double ticks, double ticksPerSecond) {
    }

    /**
     * A player who can be shown.
     *
     * @param id Their UUID.
     * @param name Their name.
     * @param colour The colour that the game's locator bar shows them in, as RGB.
     * @param textures Their profile's textures, as the game has them, if they have any.
     * @param place Where they are, if they can be shown on a map.
     * @param stats How they're doing, if they can be shown on a map, and stats are sent.
     */
    public record PlayerStatus(
        UUID id, String name, int colour, Optional<String> textures, Optional<Place> place, Optional<Stats> stats
    ) {
    }

    /**
     * Where a player is.
     *
     * @param dimension The dimension they're in.
     * @param x Where their feet are, from west to east.
     * @param y Where their feet are, from the bottom to the top.
     * @param z Where their feet are, from north to south.
     */
    public record Place(Identifier dimension, double x, double y, double z) {
    }

    /**
     * How a player's doing.
     *
     * @param health Their health, in half hearts.
     * @param maxHealth The most health they can have, in half hearts.
     * @param absorption Their extra health from absorption, in half hearts.
     * @param armour Their armour points.
     */
    public record Stats(float health, float maxHealth, float absorption, int armour) {
    }

    /**
     * Reads the status of a server that's running.
     *
     * @param server The server.
     * @param config Which maps there are, and what's sent about players.
     * @param hidden The players that ops have hidden, which is empty if who's hidden couldn't be
     *     read, so no players are sent.
     */
    public static Status read(MinecraftServer server, ConnectorConfig config, Optional<HiddenPlayers> hidden) {
        final var players = hidden.filter(_ -> config.players().shown())
            .map(known -> readPlayers(server, config, known));
        return new Status(true, readClocks(server), players);
    }

    /**
     * Returns the status of a server that's stopping.
     */
    public static Status stopping() {
        return new Status(false, List.of(), Optional.empty());
    }

    private static List<ClockTime> readClocks(MinecraftServer server) {
        final var pace = server.tickRateManager();
        final var ticksPerSecond = pace.runsNormally() ? pace.tickrate() : 0;
        return server.registryAccess().lookupOrThrow(Registries.WORLD_CLOCK).listElements()
            .map(clock -> {
                // Its rate is 0 if it's stopped, whether it's paused or time isn't set to go on
                final var state = server.clockManager().getInstance(clock).packNetworkState(server);
                final var ticks = state.totalTicks() + (double) state.partialTick();
                return new ClockTime(clock.key().identifier().toString(), ticks, state.rate() * ticksPerSecond);
            })
            .toList();
    }

    // Leaves out players hidden completely, and where players are hidden from the map
    private static List<PlayerStatus> readPlayers(
        MinecraftServer server, ConnectorConfig config, HiddenPlayers hidden
    ) {
        final var mapped = config.maps().stream()
            .map(ConnectorConfig.MapSettings::dimension)
            .collect(Collectors.toSet());
        final var players = new ArrayList<PlayerStatus>();
        for (final var player : server.getPlayerList().getPlayers()) {
            final var way = hidden.wayOf(player.getUUID());
            if (way.isPresent() && way.get() == HiddenPlayers.Way.COMPLETELY) {
                continue;
            }
            final var place = way.isEmpty() ? placeOf(player, mapped) : Optional.<Place>empty();
            final var stats = config.players().statsShown() ? place.map(_ -> statsOf(player)) : Optional.<Stats>empty();
            players.add(new PlayerStatus(
                player.getUUID(), player.getGameProfile().name(), colourOf(player), texturesOf(player), place, stats
            ));
        }
        return players;
    }

    // Where a player is, unless the game hides them, or there's no map of their dimension
    private static Optional<Place> placeOf(ServerPlayer player, Set<Identifier> mapped) {
        final var dimension = player.level().dimension().identifier();
        if (player.isSpectator() || player.isInvisible() || !mapped.contains(dimension)) {
            return Optional.empty();
        }
        return Optional.of(new Place(dimension, player.getX(), player.getY(), player.getZ()));
    }

    private static Stats statsOf(ServerPlayer player) {
        return new Stats(
            player.getHealth(), player.getMaxHealth(), player.getAbsorptionAmount(), player.getArmorValue()
        );
    }

    // The colour that's been set for them with /waypoint, or the one the game picks from their UUID
    private static int colourOf(ServerPlayer player) {
        return player.waypointIcon().color.orElseGet(() ->
            ARGB.setBrightness(ARGB.color(255, player.getUUID().hashCode()), LOCATOR_BAR_BRIGHTNESS)
        );
    }

    private static Optional<String> texturesOf(ServerPlayer player) {
        return player.getGameProfile().properties().get("textures").stream().findFirst().map(Property::value);
    }

    /**
     * Writes the status as the service reads it.
     */
    public String toJson() {
        final var json = new JsonObject();
        json.addProperty("format", Formats.STATUS);
        json.addProperty("running", running);
        final var clocksJson = new JsonArray();
        for (final var clock : clocks) {
            final var clockJson = new JsonObject();
            clockJson.addProperty("id", clock.id());
            clockJson.addProperty("ticks", clock.ticks());
            clockJson.addProperty("ticks_per_second", clock.ticksPerSecond());
            clocksJson.add(clockJson);
        }
        json.add("clocks", clocksJson);
        players.ifPresent(shown -> {
            final var playersJson = new JsonArray();
            shown.forEach(player -> playersJson.add(toJson(player)));
            json.add("players", playersJson);
        });
        return json.toString();
    }

    private static JsonObject toJson(PlayerStatus player) {
        final var json = new JsonObject();
        json.addProperty("id", player.id().toString());
        json.addProperty("name", player.name());
        json.addProperty("colour", "#" + HexFormat.of().toHexDigits(player.colour() & 0xffffff, 6));
        player.textures().flatMap(Status::skinIn).ifPresent(skin -> json.addProperty("skin", skin));
        player.place().ifPresent(place -> {
            final var placeJson = new JsonObject();
            placeJson.addProperty("dimension", place.dimension().toString());
            placeJson.addProperty("x", place.x());
            placeJson.addProperty("y", place.y());
            placeJson.addProperty("z", place.z());
            json.add("place", placeJson);
        });
        player.stats().ifPresent(stats -> {
            final var statsJson = new JsonObject();
            statsJson.addProperty("health", stats.health());
            statsJson.addProperty("max_health", stats.maxHealth());
            statsJson.addProperty("absorption", stats.absorption());
            statsJson.addProperty("armour", stats.armour());
            json.add("stats", statsJson);
        });
        return json;
    }

    // The address of the skin in a profile's textures, which are JSON in Base64. Textures that
    // can't be read count as having no skin.
    private static Optional<String> skinIn(String textures) {
        try {
            final var json = new String(Base64.getDecoder().decode(textures), StandardCharsets.UTF_8);
            return Optional.ofNullable(GSON.fromJson(json, ProfileTextures.class))
                .map(ProfileTextures::textures)
                .map(each -> each.get("SKIN"))
                .map(ProfileTextures.Texture::url);
        } catch (IllegalArgumentException | JsonParseException e) {
            return Optional.empty();
        }
    }

    // What's in a profile's textures, e.g. {"textures": {"SKIN": {"url": "http://…"}}}
    private record ProfileTextures(Map<String, Texture> textures) {
        private record Texture(String url) {
        }
    }
}
