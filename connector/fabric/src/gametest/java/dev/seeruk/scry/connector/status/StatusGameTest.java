package dev.seeruk.scry.connector.status;

import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.world.MapKind;
import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.resources.Identifier;
import net.minecraft.util.ARGB;

import java.io.IOException;
import java.nio.file.Files;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

// Mock players are the only way to have players in game tests, though they're to be removed
@SuppressWarnings("removal")
public class StatusGameTest {
    // Players stay on the server once they've joined, so each test only looks at its own

    private static final ConnectorConfig.MapSettings OVERWORLD = new ConnectorConfig.MapSettings(
        "overworld", "Overworld", Identifier.withDefaultNamespace("overworld"), MapKind.SURFACE, Optional.empty()
    );
    private static final ConnectorConfig.MapSettings NETHER = new ConnectorConfig.MapSettings(
        "nether", "Nether", Identifier.withDefaultNamespace("the_nether"), MapKind.CAVE, Optional.empty()
    );

    @GameTest
    public void placesPlayersWhoCanBeSeen(GameTestHelper helper) throws IOException {
        final var player = helper.makeMockServerPlayerInLevel();

        final var status = read(helper, config(OVERWORLD, true), hidden());

        final var read = playerIn(status, player.getUUID()).orElseThrow();
        helper.assertTrue(read.place().isPresent(), "Didn't place the player");
        helper.assertValueEqual(read.place().get().y(), player.getY(), "player's Y");
        helper.assertTrue(read.stats().isPresent(), "Didn't send how the player's doing");
        helper.succeed();
    }

    // Mock players are always in creative mode, so this can't check spectators too
    @GameTest
    public void listsInvisiblePlayersWithoutPlacingThem(GameTestHelper helper) throws IOException {
        final var player = helper.makeMockServerPlayerInLevel();
        player.setInvisible(true);

        final var status = read(helper, config(OVERWORLD, true), hidden());

        final var read = playerIn(status, player.getUUID()).orElseThrow();
        helper.assertTrue(read.place().isEmpty(), "Placed an invisible player");
        helper.assertTrue(read.stats().isEmpty(), "Sent how an invisible player is doing");
        helper.succeed();
    }

    @GameTest
    public void listsPlayersWithoutPlacingThemWhereTheresNoMap(GameTestHelper helper) throws IOException {
        final var player = helper.makeMockServerPlayerInLevel();

        final var status = read(helper, config(NETHER, true), hidden());

        helper.assertTrue(playerIn(status, player.getUUID()).orElseThrow().place().isEmpty(), "Placed the player");
        helper.succeed();
    }

    @GameTest
    public void hidesPlayersAsOpsSay(GameTestHelper helper) throws IOException {
        final var fromMap = helper.makeMockServerPlayerInLevel();
        final var completely = helper.makeMockServerPlayerInLevel();
        final var hidden = hidden();
        hidden.hide(fromMap.getUUID(), "fromMap", HiddenPlayers.Way.FROM_MAP);
        hidden.hide(completely.getUUID(), "completely", HiddenPlayers.Way.COMPLETELY);

        final var status = read(helper, config(OVERWORLD, true), hidden);

        final var hiddenFromMap = playerIn(status, fromMap.getUUID()).orElseThrow();
        helper.assertTrue(hiddenFromMap.place().isEmpty(), "Placed a hidden player");
        helper.assertTrue(playerIn(status, completely.getUUID()).isEmpty(), "Listed a completely hidden player");
        hidden.stop();
        helper.succeed();
    }

    @GameTest
    public void sendsNoPlayersOrStatsIfTheyreTurnedOff(GameTestHelper helper) throws IOException {
        final var player = helper.makeMockServerPlayerInLevel();

        final var noStats = read(helper, config(OVERWORLD, true, false), hidden());
        final var noPlayers = read(helper, config(OVERWORLD, false, false), hidden());

        helper.assertTrue(playerIn(noStats, player.getUUID()).orElseThrow().stats().isEmpty(), "Sent stats");
        helper.assertTrue(noPlayers.players().isEmpty(), "Sent players");
        helper.succeed();
    }

    @GameTest
    public void coloursPlayersAsTheLocatorBarDoes(GameTestHelper helper) throws IOException {
        final var picked = helper.makeMockServerPlayerInLevel();
        final var set = helper.makeMockServerPlayerInLevel();
        set.waypointIcon().color = Optional.of(0x123456);

        final var status = read(helper, config(OVERWORLD, true), hidden());

        final var expected = ARGB.setBrightness(ARGB.color(255, picked.getUUID().hashCode()), 0.9f);
        helper.assertValueEqual(playerIn(status, picked.getUUID()).orElseThrow().colour(), expected, "picked colour");
        helper.assertValueEqual(playerIn(status, set.getUUID()).orElseThrow().colour(), 0x123456, "set colour");
        helper.succeed();
    }

    private static Status read(GameTestHelper helper, ConnectorConfig config, HiddenPlayers hidden) {
        return Status.read(helper.getLevel().getServer(), config, Optional.of(hidden));
    }

    private static ConnectorConfig config(ConnectorConfig.MapSettings map, boolean players) {
        return config(map, players, true);
    }

    private static ConnectorConfig config(ConnectorConfig.MapSettings map, boolean players, boolean stats) {
        return new ConnectorConfig(
            new ConnectorConfig.Service(Optional.empty(), "", ""),
            List.of(map),
            List.of(),
            new ConnectorConfig.AssetPack(false, List.of()),
            new ConnectorConfig.Imports(100),
            new ConnectorConfig.Changes(Duration.ofSeconds(2), Duration.ofSeconds(10), 4),
            new ConnectorConfig.Status(Duration.ofSeconds(1)),
            new ConnectorConfig.Players(players, stats),
            new ConnectorConfig.Banners(true),
            new ConnectorConfig.Layers(List.of())
        );
    }

    private static HiddenPlayers hidden() throws IOException {
        return HiddenPlayers.read(Files.createTempDirectory("scry").resolve("hidden-players.json"));
    }

    private static Optional<Status.PlayerStatus> playerIn(Status status, UUID id) {
        return status.players().orElseThrow().stream().filter(player -> player.id().equals(id)).findFirst();
    }
}
