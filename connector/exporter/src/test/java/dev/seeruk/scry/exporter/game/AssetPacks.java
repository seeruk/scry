package dev.seeruk.scry.exporter.game;

import dev.seeruk.scry.exporter.pack.AssetPack;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Utilities for looking things up in an asset pack.
 */
final class AssetPacks {
    private AssetPacks() {}

    /**
     * Finds how a block looks.
     *
     * @param pack The pack to look in.
     * @param block The block's ID, e.g. {@code minecraft:grass_block}.
     * @param state The state's properties, e.g. {@code snowy=false}, or nothing if it has none.
     */
    static AssetPack.Look look(AssetPack pack, String block, String state) {
        return pack.blocks().looks().get(pack.blocks().blocks().get(block).get(state));
    }

    /**
     * The faces of a look's first variant.
     */
    static List<AssetPack.Face> faces(AssetPack pack, AssetPack.Look look) {
        final var model = pack.blocks().models().get(look.variants().getFirst().model());
        return model.stream().map(pack.blocks().faces()::get).toList();
    }

    /**
     * The names of the textures on a look's first variant.
     */
    static Set<String> textures(AssetPack pack, AssetPack.Look look) {
        return faces(pack, look).stream()
            .map(face -> pack.blocks().textures().get(face.texture()).name())
            .collect(Collectors.toSet());
    }
}
