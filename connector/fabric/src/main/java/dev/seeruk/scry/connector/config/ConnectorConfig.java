package dev.seeruk.scry.connector.config;

import com.mojang.serialization.Codec;
import com.mojang.serialization.DataResult;
import com.mojang.serialization.Dynamic;
import com.mojang.serialization.JavaOps;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import dev.seeruk.scry.connector.world.MapKind;
import net.minecraft.resources.Identifier;

import java.net.URI;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;

/**
 * @param service How to reach the service.
 * @param maps The maps to show.
 * @param dimensions The names of dimensions, where they're set.
 * @param assetPack How the asset pack is made.
 * @param imports How imports are done.
 * @param changes How changes are sent.
 * @param status How the status is sent.
 * @param players What's sent about players.
 * @param banners What's sent about banners.
 * @param layers Which of other mods' layers are sent.
 */
public record ConnectorConfig(
    Service service, List<MapSettings> maps, List<DimensionSettings> dimensions, AssetPack assetPack, Imports imports,
    Changes changes, Status status, Players players, Banners banners, Layers layers
) {
    static final Codec<ConnectorConfig> CODEC = RecordCodecBuilder.create(instance -> instance.group(
        Service.CODEC.fieldOf("service").forGetter(ConnectorConfig::service),
        MapSettings.CODEC.listOf().validate(ConnectorConfig::checkMapIds).fieldOf("maps")
            .forGetter(ConnectorConfig::maps),
        DimensionSettings.CODEC.listOf().validate(ConnectorConfig::checkDimensionIds).fieldOf("dimensions")
            .forGetter(ConnectorConfig::dimensions),
        AssetPack.CODEC.fieldOf("asset_pack").forGetter(ConnectorConfig::assetPack),
        Imports.CODEC.fieldOf("import").forGetter(ConnectorConfig::imports),
        Changes.CODEC.fieldOf("changes").forGetter(ConnectorConfig::changes),
        Status.CODEC.fieldOf("status").forGetter(ConnectorConfig::status),
        Players.CODEC.fieldOf("players").forGetter(ConnectorConfig::players),
        Banners.CODEC.fieldOf("banners").forGetter(ConnectorConfig::banners),
        Layers.CODEC.fieldOf("layers").forGetter(ConnectorConfig::layers)
    ).apply(instance, ConnectorConfig::new));

    private static DataResult<List<MapSettings>> checkMapIds(List<MapSettings> maps) {
        final var ids = new HashSet<String>();
        for (final var map : maps) {
            if (!ids.add(map.id())) {
                return DataResult.error(() -> "There's more than one map with the ID '" + map.id() + "'");
            }
        }
        return DataResult.success(maps);
    }

    private static DataResult<List<DimensionSettings>> checkDimensionIds(List<DimensionSettings> dimensions) {
        final var ids = new HashSet<Identifier>();
        for (final var dimension : dimensions) {
            if (!ids.add(dimension.id())) {
                return DataResult.error(() -> "The dimension '" + dimension.id() + "' is named more than once");
            }
        }
        return DataResult.success(dimensions);
    }

    /**
     * @param address The service's address, if it's been set.
     * @param world The ID of the world that the server runs, as in the service's config.
     * @param key The secret that the service knows the world's connector by.
     */
    public record Service(Optional<URI> address, String world, String key) {
        private static final Codec<Optional<URI>> ADDRESS_CODEC = Codec.STRING.comapFlatMap(
            Service::parseAddress, address -> address.map(URI::toString).orElse("")
        );

        private static final Codec<String> WORLD_CODEC = Codec.STRING.validate(Service::checkWorld);

        // Says what's wrong without the key itself, so it can't end up in a log
        private static final Codec<String> KEY_CODEC = Codec.PASSTHROUGH.comapFlatMap(
            Service::parseKey, key -> new Dynamic<>(JavaOps.INSTANCE, key)
        );

        static final Codec<Service> CODEC = RecordCodecBuilder.<Service>create(instance -> instance.group(
            ADDRESS_CODEC.fieldOf("address").forGetter(Service::address),
            WORLD_CODEC.fieldOf("world").forGetter(Service::world),
            KEY_CODEC.fieldOf("key").forGetter(Service::key)
        ).apply(instance, Service::new)).validate(Service::checkComplete);

        private static DataResult<Optional<URI>> parseAddress(String address) {
            if (address.isBlank()) {
                return DataResult.success(Optional.empty());
            }
            if (!address.matches("https?://[^/].*")) {
                return DataResult.error(() -> "The service's address should start with http:// or https://");
            }
            try {
                return checkAddress(URI.create(address));
            } catch (IllegalArgumentException e) {
                return DataResult.error(() -> "The service's address isn't a web address");
            }
        }

        private static DataResult<Optional<URI>> checkAddress(URI address) {
            // Java gives no host if it's one that it can't connect to
            if (address.getHost() == null || address.getPort() > 65_535) {
                return DataResult.error(() -> "The service's address has a host or port that can't be used. "
                    + "Hosts can't have underscores in them");
            }
            if (address.getRawQuery() != null || address.getRawFragment() != null) {
                return DataResult.error(() -> "The service's address shouldn't have a ? or # in it");
            }
            return DataResult.success(Optional.of(address));
        }

        private static DataResult<String> checkWorld(String world) {
            if (!world.matches("[a-z0-9_-]*")) {
                return DataResult.error(() -> "The world's ID can only have a to z, 0 to 9, - and _ in it, unlike '"
                    + world + "'");
            }
            return DataResult.success(world);
        }

        private static DataResult<String> parseKey(Dynamic<?> value) {
            final var key = value.asString().result();
            if (key.isEmpty()) {
                return DataResult.error(() -> "The service's key should be text, so put quotes around it");
            }
            if (!key.get().matches("[!-~]*")) {
                return DataResult.error(() -> "The service's key can only have plain letters, numbers, and symbols");
            }
            return DataResult.success(key.get());
        }

        private static DataResult<Service> checkComplete(Service service) {
            if (service.address().isPresent() && service.world().isEmpty()) {
                return DataResult.error(() -> "The service needs the world's ID, as well as an address");
            }
            if (service.address().isPresent() && service.key().isEmpty()) {
                return DataResult.error(() -> "The service needs a key, as well as an address");
            }
            return DataResult.success(service);
        }

        // Leaves the key out, so it can't end up in a log
        @Override
        public String toString() {
            return "Service[address=" + address + ", world=" + world + "]";
        }
    }

    /**
     * @param id Identifies the map, so it must be unique.
     * @param name The map's name, as visitors see it.
     * @param dimension The dimension that it's a map of, e.g. {@code minecraft:the_nether}.
     * @param kind Which of the dimension's blocks are on the map.
     * @param cutAbove The Y that everything above is left out of the map, if there is one.
     */
    public record MapSettings(String id, String name, Identifier dimension, MapKind kind, Optional<Integer> cutAbove) {
        private static final Codec<String> ID_CODEC = Codec.STRING.validate(id -> id.matches("[a-z0-9_-]+")
            ? DataResult.success(id)
            : DataResult.error(() -> "A map's ID can only have a to z, 0 to 9, - and _ in it, unlike '" + id + "'"));

        private static final Codec<MapKind> KIND_CODEC = Codec.STRING.comapFlatMap(
            MapSettings::parseKind, MapKind::key
        );

        static final Codec<MapSettings> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            ID_CODEC.fieldOf("id").forGetter(MapSettings::id),
            Codec.STRING.fieldOf("name").forGetter(MapSettings::name),
            Identifier.CODEC.fieldOf("dimension").forGetter(MapSettings::dimension),
            KIND_CODEC.fieldOf("kind").forGetter(MapSettings::kind),
            Codec.INT.optionalFieldOf("cut_above").forGetter(MapSettings::cutAbove)
        ).apply(instance, MapSettings::new));

        private static DataResult<MapKind> parseKind(String kind) {
            return switch (kind) {
                case "surface" -> DataResult.success(MapKind.SURFACE);
                case "cave" -> DataResult.success(MapKind.CAVE);
                default -> DataResult.error(() -> "A map's kind should be surface or cave, not '" + kind + "'");
            };
        }
    }

    /**
     * @param id The dimension's ID, e.g. {@code aether:the_aether}.
     * @param name The dimension's name, as visitors see it.
     */
    public record DimensionSettings(Identifier id, String name) {
        private static final Codec<String> NAME_CODEC = Codec.STRING.validate(name -> name.isBlank()
            ? DataResult.error(() -> "A dimension's name can't be empty")
            : DataResult.success(name));

        static final Codec<DimensionSettings> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            Identifier.CODEC.fieldOf("id").forGetter(DimensionSettings::id),
            NAME_CODEC.fieldOf("name").forGetter(DimensionSettings::name)
        ).apply(instance, DimensionSettings::new));
    }

    /**
     * @param eulaAccepted Whether the owner accepts the Minecraft EULA.
     * @param resourcePacks Paths to the resource packs to use, with the top one first.
     */
    public record AssetPack(boolean eulaAccepted, List<String> resourcePacks) {
        static final Codec<AssetPack> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            Codec.BOOL.fieldOf("accept_minecraft_eula").forGetter(AssetPack::eulaAccepted),
            Codec.STRING.listOf().fieldOf("resource_packs").forGetter(AssetPack::resourcePacks)
        ).apply(instance, AssetPack::new));
    }

    /**
     * @param chunksPerSecond The most chunks to import in a second.
     */
    public record Imports(int chunksPerSecond) {
        static final Codec<Imports> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            Codec.intRange(1, 100_000).fieldOf("chunks_per_second").forGetter(Imports::chunksPerSecond)
        ).apply(instance, Imports::new));
    }

    /**
     * @param betweenSends How long to wait between sending changes.
     * @param betweenReads How long to wait before reading a tile again.
     * @param tilesPerSend The most tiles to read for each send.
     */
    public record Changes(Duration betweenSends, Duration betweenReads, int tilesPerSend) {
        private static final Codec<Duration> SECONDS_CODEC = Codec.intRange(1, 3_600)
            .xmap(Duration::ofSeconds, duration -> (int) duration.toSeconds());

        // A message can have up to 1,024 chunks, which is 16 tiles
        static final Codec<Changes> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            SECONDS_CODEC.fieldOf("seconds_between_sends").forGetter(Changes::betweenSends),
            SECONDS_CODEC.fieldOf("seconds_between_reads").forGetter(Changes::betweenReads),
            Codec.intRange(1, 16).fieldOf("tiles_per_send").forGetter(Changes::tilesPerSend)
        ).apply(instance, Changes::new));
    }

    /**
     * @param betweenSends How long to wait between sending the status.
     */
    public record Status(Duration betweenSends) {
        // The service refuses statuses that come more often than every 250 ms
        static final Codec<Status> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            Codec.doubleRange(0.25, 10)
                .xmap(
                    seconds -> Duration.ofMillis(Math.round(seconds * 1000)),
                    duration -> duration.toMillis() / 1000.0
                )
                .fieldOf("seconds_between_sends")
                .forGetter(Status::betweenSends)
        ).apply(instance, Status::new));
    }

    /**
     * @param shown Whether players are sent at all.
     * @param statsShown Whether each player's stats are sent, e.g. their health.
     */
    public record Players(boolean shown, boolean statsShown) {
        static final Codec<Players> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            Codec.BOOL.fieldOf("show").forGetter(Players::shown),
            Codec.BOOL.fieldOf("show_stats").forGetter(Players::statsShown)
        ).apply(instance, Players::new));
    }

    /**
     * @param shown Whether named banners are sent at all.
     */
    public record Banners(boolean shown) {
        static final Codec<Banners> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            Codec.BOOL.fieldOf("show").forGetter(Banners::shown)
        ).apply(instance, Banners::new));
    }

    /**
     * @param hidden The IDs of the layers that aren't sent at all, e.g.
     *     {@code seers-resource-zones:zones}.
     */
    public record Layers(List<String> hidden) {
        // A namespace and a path, as the game's IDs have
        private static final String ID = "[a-z0-9_.-]+:[a-z0-9_./-]+";

        private static final Codec<String> ID_CODEC = Codec.STRING.validate(id -> id.matches(ID)
            ? DataResult.success(id)
            : DataResult.error(() -> "A layer's ID is a namespace and a path, like seers-resource-zones:zones, "
                + "unlike '" + id + "'"));

        static final Codec<Layers> CODEC = RecordCodecBuilder.create(instance -> instance.group(
            ID_CODEC.listOf().fieldOf("hidden").forGetter(Layers::hidden)
        ).apply(instance, Layers::new));
    }
}
