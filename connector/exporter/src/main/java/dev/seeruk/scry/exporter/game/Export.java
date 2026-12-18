package dev.seeruk.scry.exporter.game;

import dev.seeruk.scry.exporter.pack.AssetPack;
import dev.seeruk.scry.exporter.pack.AssetPackWriter;
import dev.seeruk.scry.exporter.pack.Indexed;
import net.minecraft.SharedConstants;
import net.minecraft.client.ClientBootstrap;
import net.minecraft.client.renderer.block.FluidModel;
import net.minecraft.client.renderer.block.FluidStateModelSet;
import net.minecraft.client.resources.model.sprite.MaterialBaker;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.packs.resources.ResourceManager;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;

import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * Makes asset packs from the game that's on the classpath.
 */
public final class Export {
    private static final List<String> COLORMAPS = List.of("grass", "foliage", "dry_foliage");

    private Export() {}

    /**
     * Makes an asset pack, and writes it to a file.
     *
     * @param resourcePacks The resource packs to use, with the top one first.
     * @param output The file to write.
     */
    public static void run(List<Path> resourcePacks, Path output) throws IOException {
        AssetPackWriter.write(assetPack(resourcePacks), output);
    }

    static AssetPack assetPack(List<Path> resourcePacks) throws IOException {
        startGame();
        try (final var resources = GameResources.open(resourcePacks)) {
            final var details = new AssetPack.Details(
                AssetPack.FORMAT,
                SharedConstants.getCurrentVersion().id(),
                resourcePacks.stream().map(path -> path.getFileName().toString()).toList()
            );
            final var packTextures = new Indexed<Sprite>();
            final var blocks = blocks(resources, packTextures);

            final var images = new HashMap<>(colormaps(resources));
            images.putAll(defaultSkins(resources));
            final var sprites = packTextures.items();
            for (var i = 0; i < sprites.size(); i++) {
                images.put(imagePath(i), sprites.get(i).frames());
            }
            return new AssetPack(details, blocks, images);
        }
    }

    // Does as little of what the game does when it starts as possible, e.g. registering its blocks
    private static void startGame() {
        // The game's own settings for logging leave a folder of logs behind
        System.setProperty("log4j2.configurationFile", "exporter-log4j2.xml");
        // It also sends anything printed to its logs, which would hide errors
        final var out = System.out;
        final var err = System.err;
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        ClientBootstrap.bootstrap();
        System.setOut(out);
        System.setErr(err);
    }

    private static AssetPack.Blocks blocks(ResourceManager resources, Indexed<Sprite> packTextures) {
        final var textures = new Textures(resources);
        final var materials = new MaterialBaker(textures.blocks(), textures.blocks());
        final var looks = new BlockLooks(resources, textures, materials, packTextures);

        final var blocks = new TreeMap<String, Map<String, Integer>>();
        for (final var block : BuiltInRegistries.BLOCK) {
            final var states = new TreeMap<String, Integer>();
            for (final var state : block.getStateDefinition().getPossibleStates()) {
                states.put(name(state), looks.add(state));
            }
            blocks.put(BuiltInRegistries.BLOCK.getKey(block).toString(), states);
        }
        final var fluids = addFluids(materials, packTextures);
        return new AssetPack.Blocks(
            blocks, looks.looks(), looks.models(), looks.faces(), fluids, textures(packTextures)
        );
    }

    // Sorted, so the same state always has the same name, e.g. "facing=north,lit=false"
    private static String name(BlockState state) {
        return state.getValues()
            .map(Property.Value::toString)
            .sorted()
            .collect(Collectors.joining(","));
    }

    private static Map<String, AssetPack.Fluid> addFluids(MaterialBaker materials, Indexed<Sprite> packTextures) {
        final var models = new TreeMap<String, FluidModel>();
        FluidStateModelSet.bake(materials).forEach((fluid, model) ->
            models.put(BuiltInRegistries.FLUID.getKey(fluid).toString(), model));

        // In order, so that the pack's textures always come out in the same order too
        final var fluids = new TreeMap<String, AssetPack.Fluid>();
        models.forEach((name, model) -> fluids.put(name, addFluid(model, packTextures)));
        return fluids;
    }

    // Adds the fluid's textures to the pack's
    private static AssetPack.Fluid addFluid(FluidModel model, Indexed<Sprite> packTextures) {
        final var still = packTextures.add((Sprite) model.stillMaterial().sprite());
        final var flowing = packTextures.add((Sprite) model.flowingMaterial().sprite());
        final var overlay = model.overlayMaterial();
        final var tint = model.tintSource();
        return new AssetPack.Fluid(
            still,
            flowing,
            overlay == null ? null : packTextures.add((Sprite) overlay.sprite()),
            Faces.layer(model.layer()),
            tint == null ? null : Tints.of(tint, Blocks.WATER.defaultBlockState())
        );
    }

    private static List<AssetPack.Texture> textures(Indexed<Sprite> packTextures) {
        final var textures = new ArrayList<AssetPack.Texture>();
        for (final var sprite : packTextures.items()) {
            textures.add(new AssetPack.Texture(
                sprite.contents().name().toString(),
                imagePath(textures.size()),
                sprite.contents().width(),
                sprite.contents().height(),
                sprite.animation().orElse(null)
            ));
        }
        return textures;
    }

    private static String imagePath(int texture) {
        return "textures/" + texture + ".png";
    }

    // In the order that the game picks them from, so a player's is the same as in the game
    private static Map<String, BufferedImage> defaultSkins(ResourceManager resources) throws IOException {
        final var skins = new HashMap<String, BufferedImage>();
        final var defaults = Internals.defaultSkins();
        for (var i = 0; i < defaults.size(); i++) {
            final var texture = defaults.get(i).body().texturePath();
            skins.put("skins/" + i + ".png", Images.read(resources.getResourceOrThrow(texture)));
        }
        return skins;
    }

    private static Map<String, BufferedImage> colormaps(ResourceManager resources) throws IOException {
        final var colormaps = new HashMap<String, BufferedImage>();
        for (final var name : COLORMAPS) {
            final var file = Identifier.withDefaultNamespace("textures/colormap/" + name + ".png");
            colormaps.put("colormaps/" + name + ".png", Images.read(resources.getResourceOrThrow(file)));
        }
        return colormaps;
    }
}
