package dev.seeruk.scry.exporter.game;

import net.minecraft.network.chat.Component;
import net.minecraft.server.packs.FilePackResources;
import net.minecraft.server.packs.PackLocationInfo;
import net.minecraft.server.packs.PackResources;
import net.minecraft.server.packs.PackSelectionConfig;
import net.minecraft.server.packs.PackType;
import net.minecraft.server.packs.PathPackResources;
import net.minecraft.server.packs.VanillaPackResourcesBuilder;
import net.minecraft.server.packs.repository.Pack;
import net.minecraft.server.packs.repository.PackSource;
import net.minecraft.server.packs.resources.CloseableResourceManager;
import net.minecraft.server.packs.resources.MultiPackResourceManager;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Utilities for opening the game's own resources, and resource packs.
 */
final class GameResources {
    private GameResources() {}

    /**
     * Opens the game's resources, with resource packs over them.
     *
     * @param resourcePacks The resource packs, with the top one first.
     */
    static CloseableResourceManager open(List<Path> resourcePacks) throws IOException {
        final var packs = new ArrayList<PackResources>();
        packs.add(new VanillaPackResourcesBuilder()
            .exposeNamespace("minecraft")
            .pushJarResources()
            .build(location("vanilla"))
            .fullResources());
        // The game wants the top one last
        for (final var path : resourcePacks.reversed()) {
            packs.addAll(openPack(path));
        }
        return new MultiPackResourceManager(PackType.CLIENT_RESOURCES, packs);
    }

    private static List<PackResources> openPack(Path path) throws IOException {
        if (!Files.exists(path)) {
            throw new IOException("There's no resource pack at " + path);
        }

        final var contents = Files.isDirectory(path)
            ? new PathPackResources.PathResourcesSupplier(path)
            : new FilePackResources.FileResourcesSupplier(path);
        final var selection = new PackSelectionConfig(false, Pack.Position.TOP, false);
        final var pack = Pack.readMetaAndCreate(
            location(path.getFileName().toString()), contents, PackType.CLIENT_RESOURCES, selection
        );
        if (pack == null) {
            throw new IOException(path + " isn't a resource pack that this version of Minecraft can read");
        }
        if (!pack.getCompatibility().isCompatible()) {
            System.err.println(path + " was made for another version of Minecraft, so parts of it may not work");
        }
        return pack.open().toList();
    }

    private static PackLocationInfo location(String name) {
        return new PackLocationInfo(name, Component.literal(name), PackSource.DEFAULT, Optional.empty());
    }
}
