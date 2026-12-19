package dev.seeruk.scry.connector;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import dev.seeruk.scry.api.internal.LayerStore;
import dev.seeruk.scry.connector.config.ConfigFiles;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.sending.ChangedChunks;
import dev.seeruk.scry.connector.sending.ChunkSender;
import dev.seeruk.scry.connector.layers.LayerSender;
import dev.seeruk.scry.connector.looks.LooksSender;
import dev.seeruk.scry.connector.service.ServiceClient;
import dev.seeruk.scry.connector.status.HiddenPlayers;
import dev.seeruk.scry.connector.status.StatusSender;
import dev.seeruk.scry.connector.world.BlockChangedCallback;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerChunkEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.commands.CommandPermissionLevels;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.commands.arguments.GameProfileArgument;
import net.minecraft.commands.arguments.StringArgument;
import net.minecraft.commands.suggestions.SuggestLiteralString;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.players.NameAndId;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.storage.LevelResource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * Starts the connector along with the server, and stops it too.
 */
public final class ScryConnector implements ModInitializer {
    private static final Logger LOGGER = LoggerFactory.getLogger(ScryConnector.class);
    private static final int TICKS_PER_SECOND = 20;
    private static final String NO_ADDRESS = "Scry's config has no address for the service";
    private static final String UNREADABLE_HIDDEN = "Scry couldn't read who's hidden, so see the server's log";

    // There's only a server, and something to connect to, some of the time
    private Optional<ServiceClient> service = Optional.empty();
    private Optional<ChangedChunks> changed = Optional.empty();
    private Optional<ChunkSender> sender = Optional.empty();
    private Optional<LooksSender> looks = Optional.empty();
    private Optional<StatusSender> status = Optional.empty();
    private Optional<LayerSender> layers = Optional.empty();
    // Who's hidden is kept whether or not there's a service, and is empty if it couldn't be read
    private Optional<HiddenPlayers> hidden = Optional.empty();

    @Override
    public void onInitialize() {
        final var config = ConfigFiles.load(FabricLoader.getInstance().getConfigDir().resolve("scry"));

        ServerLifecycleEvents.SERVER_STARTING.register(_ -> recordChangesIfConnecting(config));
        ServerLifecycleEvents.SERVER_STARTED.register(this::readHiddenPlayers);
        ServerLifecycleEvents.SERVER_STARTED.register(server -> connect(server, config));
        ServerLifecycleEvents.SERVER_STOPPING.register(_ -> disconnect());
        ServerLifecycleEvents.SERVER_STOPPING.register(_ -> stopWritingHiddenPlayers());
        // Mods set their layers again when a server starts. Sending stopped as the server was
        // stopping, so clearing them isn't sent, and the service keeps showing them
        ServerLifecycleEvents.SERVER_STOPPED.register(_ -> LayerStore.clear());
        ServerTickEvents.END_SERVER_TICK.register(server -> onEndServerTick(server, config));
        BlockChangedCallback.EVENT.register((level, pos) -> recordChange(level, ChunkPos.pack(pos)));
        ServerChunkEvents.CHUNK_LOAD.register(this::recordChangeIfGenerated);
        CommandRegistrationCallback.EVENT.register((dispatcher, _, _) -> registerCommands(dispatcher, config));
    }

    // From before the server's started, as the chunks around a new world's spawn are generated then
    private void recordChangesIfConnecting(ConnectorConfig config) {
        if (config.service().address().isPresent()) {
            changed = Optional.of(new ChangedChunks());
        }
    }

    private void recordChange(ServerLevel level, long chunk) {
        changed.ifPresent(chunks -> chunks.add(level.dimension(), chunk));
    }

    private void recordChangeIfGenerated(ServerLevel level, LevelChunk chunk, boolean generated) {
        if (generated) {
            recordChange(level, chunk.getPos().pack());
        }
    }

    private void readHiddenPlayers(MinecraftServer server) {
        final var file = server.getWorldPath(LevelResource.ROOT).resolve("scry/hidden-players.json");
        try {
            hidden = Optional.of(HiddenPlayers.read(file));
        } catch (IOException e) {
            LOGGER.error("Couldn't read who's hidden, so no players are sent until it's fixed", e);
        }
    }

    private void connect(MinecraftServer server, ConnectorConfig config) {
        if (config.service().address().isEmpty()) {
            LOGGER.warn("There's no address for the service in config/scry/config.yml, so nothing is sent to it");
            return;
        }

        final var client = new ServiceClient(
            config.service().address().get(), config.service().world(), config.service().key()
        );
        service = Optional.of(client);
        client.start();
        sender = Optional.of(new ChunkSender(server, client, config, changed.orElseThrow()));
        sender.get().start();
        looks = Optional.of(new LooksSender(
            server.registryAccess(), client, config.assetPack(), FabricLoader.getInstance().getGameDir()
        ));
        looks.get().start();
        status = Optional.of(new StatusSender(client, config, hidden));
        layers = Optional.of(new LayerSender(client, config));
        layers.get().start();
    }

    // Every few ticks, as many as the status's config says, if the server's at its usual pace
    private void onEndServerTick(MinecraftServer server, ConnectorConfig config) {
        final var ticksBetween = Math.max(1, config.status().betweenSends().toMillis() * TICKS_PER_SECOND / 1000);
        if (server.getTickCount() % ticksBetween == 0) {
            status.ifPresent(sender -> sender.sendIfReady(server));
        }
    }

    // The status goes first, so the service hears that the server's stopping straight away
    private void disconnect() {
        status.ifPresent(StatusSender::stop);
        layers.ifPresent(LayerSender::stop);
        looks.ifPresent(LooksSender::stop);
        sender.ifPresent(ChunkSender::stop);
        service.ifPresent(ServiceClient::close);
        status = Optional.empty();
        layers = Optional.empty();
        looks = Optional.empty();
        sender = Optional.empty();
        changed = Optional.empty();
        service = Optional.empty();
    }

    private void stopWritingHiddenPlayers() {
        hidden.ifPresent(HiddenPlayers::stop);
        hidden = Optional.empty();
    }

    private void registerCommands(CommandDispatcher<CommandSourceStack> dispatcher, ConnectorConfig config) {
        final var ids = config.maps().stream().map(ConnectorConfig.MapSettings::id).toArray(String[]::new);
        dispatcher.register(Commands.literal("scry")
            .requires(Commands.hasPermission(CommandPermissionLevels.LEVEL_ADMINS))
            .then(Commands.literal("import")
                .executes(context -> startImportsAgain(context.getSource()))
                .then(Commands.argument("map", StringArgument.word())
                    .suggests(SuggestLiteralString.suggestLiteral(ids))
                    .executes(this::startImportAgain)))
            .then(Commands.literal("players")
                .then(Commands.literal("hide")
                    .then(Commands.argument("player", GameProfileArgument.gameProfile())
                        .executes(context -> hidePlayers(context, HiddenPlayers.Way.FROM_MAP))
                        .then(Commands.literal("completely")
                            .executes(context -> hidePlayers(context, HiddenPlayers.Way.COMPLETELY)))))
                .then(Commands.literal("show")
                    .then(Commands.argument("player", GameProfileArgument.gameProfile())
                        .executes(this::showPlayers)))
                .then(Commands.literal("hidden")
                    .executes(context -> listHiddenPlayers(context.getSource())))));
    }

    private int startImportsAgain(CommandSourceStack source) {
        if (sender.isEmpty()) {
            source.sendFailure(Component.literal(NO_ADDRESS));
            return 0;
        }

        sender.get().startAgain();
        source.sendSuccess(() -> Component.literal("Importing every map again"), true);
        return 1;
    }

    private int startImportAgain(CommandContext<CommandSourceStack> context) {
        final var source = context.getSource();
        final var map = StringArgument.getString(context, "map");
        if (sender.isEmpty()) {
            source.sendFailure(Component.literal(NO_ADDRESS));
            return 0;
        }
        if (!sender.get().startAgain(map)) {
            source.sendFailure(Component.literal("There's no map with the ID " + map + " in Scry's config"));
            return 0;
        }

        source.sendSuccess(() -> Component.literal("Importing " + map + " again"), true);
        return 1;
    }

    private int hidePlayers(CommandContext<CommandSourceStack> context, HiddenPlayers.Way way)
        throws CommandSyntaxException {
        final var source = context.getSource();
        if (hidden.isEmpty()) {
            source.sendFailure(Component.literal(UNREADABLE_HIDDEN));
            return 0;
        }

        final var players = GameProfileArgument.getGameProfiles(context, "player");
        for (final var player : players) {
            hidden.get().hide(player.id(), player.name(), way);
        }
        final var how = way == HiddenPlayers.Way.COMPLETELY ? "completely" : "from the map";
        source.sendSuccess(() -> Component.literal("Hid " + names(players) + " " + how), true);
        return players.size();
    }

    private int showPlayers(CommandContext<CommandSourceStack> context) throws CommandSyntaxException {
        final var source = context.getSource();
        if (hidden.isEmpty()) {
            source.sendFailure(Component.literal(UNREADABLE_HIDDEN));
            return 0;
        }

        final var players = GameProfileArgument.getGameProfiles(context, "player");
        final var shown = players.stream().filter(player -> hidden.get().wayOf(player.id()).isPresent()).toList();
        if (shown.isEmpty()) {
            final var was = players.size() == 1 ? " wasn't" : " weren't";
            source.sendFailure(Component.literal(names(players) + was + " hidden"));
            return 0;
        }
        for (final var player : shown) {
            hidden.get().show(player.id());
        }
        source.sendSuccess(() -> Component.literal("Showed " + names(shown) + " again"), true);
        return shown.size();
    }

    private int listHiddenPlayers(CommandSourceStack source) {
        if (hidden.isEmpty()) {
            source.sendFailure(Component.literal(UNREADABLE_HIDDEN));
            return 0;
        }

        final var all = hidden.get().all();
        if (all.isEmpty()) {
            source.sendSuccess(() -> Component.literal("Nobody's hidden"), false);
            return 0;
        }
        final var byWay = all.stream().collect(Collectors.groupingBy(
            HiddenPlayers.Hidden::way,
            Collectors.mapping(HiddenPlayers.Hidden::name, Collectors.joining(", "))
        ));
        final var lines = List.of(
            hiddenLine("Hidden from the map", byWay.get(HiddenPlayers.Way.FROM_MAP)),
            hiddenLine("Hidden completely", byWay.get(HiddenPlayers.Way.COMPLETELY))
        );
        final var text = lines.stream().flatMap(Optional::stream).collect(Collectors.joining("\n"));
        source.sendSuccess(() -> Component.literal(text), false);
        return all.size();
    }

    // A line of the list of who's hidden, if anyone's hidden that way
    private static Optional<String> hiddenLine(String heading, String names) {
        return Optional.ofNullable(names).map(listed -> heading + ": " + listed);
    }

    private static String names(Collection<NameAndId> players) {
        return players.stream().map(NameAndId::name).collect(Collectors.joining(", "));
    }
}
