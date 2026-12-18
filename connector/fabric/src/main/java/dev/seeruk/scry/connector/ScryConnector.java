package dev.seeruk.scry.connector;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.context.CommandContext;
import dev.seeruk.scry.connector.clocks.ClockWatch;
import dev.seeruk.scry.connector.config.ConfigFiles;
import dev.seeruk.scry.connector.config.ConnectorConfig;
import dev.seeruk.scry.connector.sending.ChangedChunks;
import dev.seeruk.scry.connector.sending.ChunkSender;
import dev.seeruk.scry.connector.looks.LooksSender;
import dev.seeruk.scry.connector.service.ServiceClient;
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
import net.minecraft.commands.arguments.StringArgument;
import net.minecraft.commands.suggestions.SuggestLiteralString;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.chunk.LevelChunk;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.Optional;

/**
 * Starts the connector along with the server, and stops it too.
 */
public final class ScryConnector implements ModInitializer {
    private static final Logger LOGGER = LoggerFactory.getLogger(ScryConnector.class);
    private static final int TICKS_PER_SECOND = 20;

    // There's only a server, and something to connect to, some of the time
    private Optional<ServiceClient> service = Optional.empty();
    private Optional<ChangedChunks> changed = Optional.empty();
    private Optional<ChunkSender> sender = Optional.empty();
    private Optional<LooksSender> looks = Optional.empty();
    private Optional<ClockWatch> clocks = Optional.empty();

    @Override
    public void onInitialize() {
        final var config = ConfigFiles.load(FabricLoader.getInstance().getConfigDir().resolve("scry"));

        ServerLifecycleEvents.SERVER_STARTING.register(_ -> recordChangesIfConnecting(config));
        ServerLifecycleEvents.SERVER_STARTED.register(server -> connect(server, config));
        ServerLifecycleEvents.SERVER_STOPPING.register(_ -> disconnect());
        ServerTickEvents.END_SERVER_TICK.register(this::onEndServerTick);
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

    private void connect(MinecraftServer server, ConnectorConfig config) {
        if (config.service().address().isEmpty()) {
            LOGGER.warn("There's no address for the service in config/scry/config.yml, so nothing is sent to it");
            return;
        }

        final var client = new ServiceClient(
            config.service().address().get(), config.service().world(), config.service().key()
        );
        service = Optional.of(client);
        sender = Optional.of(new ChunkSender(server, client, config, changed.orElseThrow()));
        sender.get().start();
        looks = Optional.of(new LooksSender(
            server.registryAccess(), client, config.assetPack(), FabricLoader.getInstance().getGameDir()
        ));
        looks.get().start();
        clocks = Optional.of(new ClockWatch(client));
    }

    // Once a second, when the server's going at its usual pace
    private void onEndServerTick(MinecraftServer server) {
        if (server.getTickCount() % TICKS_PER_SECOND == 0) {
            clocks.ifPresent(watch -> watch.sendIfDue(server));
        }
    }

    private void disconnect() {
        clocks.ifPresent(ClockWatch::stop);
        looks.ifPresent(LooksSender::stop);
        sender.ifPresent(ChunkSender::stop);
        service.ifPresent(ServiceClient::close);
        clocks = Optional.empty();
        looks = Optional.empty();
        sender = Optional.empty();
        changed = Optional.empty();
        service = Optional.empty();
    }

    private void registerCommands(CommandDispatcher<CommandSourceStack> dispatcher, ConnectorConfig config) {
        final var ids = config.maps().stream().map(ConnectorConfig.MapSettings::id).toArray(String[]::new);
        dispatcher.register(Commands.literal("scry")
            .requires(Commands.hasPermission(CommandPermissionLevels.LEVEL_ADMINS))
            .then(Commands.literal("import")
                .executes(context -> startImportsAgain(context.getSource()))
                .then(Commands.argument("map", StringArgument.word())
                    .suggests(SuggestLiteralString.suggestLiteral(ids))
                    .executes(this::startImportAgain))));
    }

    private int startImportsAgain(CommandSourceStack source) {
        if (sender.isEmpty()) {
            source.sendFailure(Component.literal("Scry's config has no address for the service"));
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
            source.sendFailure(Component.literal("Scry's config has no address for the service"));
            return 0;
        }
        if (!sender.get().startAgain(map)) {
            source.sendFailure(Component.literal("There's no map with the ID " + map + " in Scry's config"));
            return 0;
        }

        source.sendSuccess(() -> Component.literal("Importing " + map + " again"), true);
        return 1;
    }
}
