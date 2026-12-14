package dev.seeruk.scry.connector.config;

import com.mojang.serialization.Codec;
import com.mojang.serialization.DataResult;
import com.mojang.serialization.Dynamic;
import com.mojang.serialization.JavaOps;
import com.mojang.serialization.codecs.RecordCodecBuilder;

import java.net.URI;
import java.util.List;
import java.util.Optional;

/**
 * @param service How to reach the service.
 * @param assetPack How the asset pack is made.
 * @param imports How imports are done.
 */
public record ConnectorConfig(Service service, AssetPack assetPack, Imports imports) {
    static final Codec<ConnectorConfig> CODEC = RecordCodecBuilder.create(instance -> instance.group(
        Service.CODEC.fieldOf("service").forGetter(ConnectorConfig::service),
        AssetPack.CODEC.fieldOf("asset_pack").forGetter(ConnectorConfig::assetPack),
        Imports.CODEC.fieldOf("import").forGetter(ConnectorConfig::imports)
    ).apply(instance, ConnectorConfig::new));

    /**
     * @param address The service's address, if it's been set.
     * @param key The secret that the service knows the connector by.
     */
    public record Service(Optional<URI> address, String key) {
        private static final Codec<Optional<URI>> ADDRESS_CODEC = Codec.STRING.comapFlatMap(
            Service::parseAddress, address -> address.map(URI::toString).orElse("")
        );

        // Says what's wrong without the key itself, so it can't end up in a log
        private static final Codec<String> KEY_CODEC = Codec.PASSTHROUGH.comapFlatMap(
            Service::parseKey, key -> new Dynamic<>(JavaOps.INSTANCE, key)
        );

        static final Codec<Service> CODEC = RecordCodecBuilder.<Service>create(instance -> instance.group(
            ADDRESS_CODEC.fieldOf("address").forGetter(Service::address),
            KEY_CODEC.fieldOf("key").forGetter(Service::key)
        ).apply(instance, Service::new)).validate(Service::checkHasKey);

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

        private static DataResult<Service> checkHasKey(Service service) {
            if (service.address().isPresent() && service.key().isEmpty()) {
                return DataResult.error(() -> "The service needs a key, as well as an address");
            }
            return DataResult.success(service);
        }

        // Leaves the key out, so it can't end up in a log
        @Override
        public String toString() {
            return "Service[address=" + address + "]";
        }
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
}
