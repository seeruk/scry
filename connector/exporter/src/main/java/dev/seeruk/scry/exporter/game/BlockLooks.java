package dev.seeruk.scry.exporter.game;

import dev.seeruk.scry.exporter.pack.AssetPack;
import dev.seeruk.scry.exporter.pack.Indexed;
import net.minecraft.client.color.block.BlockColors;
import net.minecraft.client.model.geom.EntityModelSet;
import net.minecraft.client.renderer.block.dispatch.BlockStateModel;
import net.minecraft.client.renderer.block.dispatch.BlockStateModelPart;
import net.minecraft.client.resources.model.BlockStateModelLoader;
import net.minecraft.client.resources.model.ModelBakery;
import net.minecraft.client.resources.model.sprite.MaterialBaker;
import net.minecraft.core.Direction;
import net.minecraft.server.packs.resources.ResourceManager;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.function.Predicate;
import java.util.stream.Stream;

/**
 * Works out how the game would draw each block.
 */
final class BlockLooks {
    private static final Executor SAME_THREAD = Runnable::run;

    private final BlockColors colours = BlockColors.createDefault();
    private final ModelBakery.BakingResult baked;
    private final CodeDrawnBlocks codeDrawn;
    private final Indexed<Sprite> packTextures;
    private final Indexed<AssetPack.Look> packLooks = new Indexed<>();
    private final Indexed<AssetPack.Face> packFaces = new Indexed<>();
    private final Indexed<List<Integer>> packModels = new Indexed<>();

    /**
     * @param resources The game's resources, with any resource packs over them.
     * @param textures The textures from those resources.
     * @param materials The same textures, for the game to make models with.
     * @param packTextures Where to add the textures that blocks use.
     */
    BlockLooks(
        ResourceManager resources,
        Textures textures,
        MaterialBaker materials,
        Indexed<Sprite> packTextures
    ) {
        final var states = BlockStateModelLoader.loadBlockStates(resources, SAME_THREAD).join();
        final var models = Internals.resolveModels(Internals.loadBlockModels(resources, SAME_THREAD), states);
        final var bakery = new ModelBakery(
            EntityModelSet.vanilla(), textures, null, states.models(), Map.of(), models.models(), models.missing()
        );
        this.baked = bakery.bakeModels(materials, SAME_THREAD).join();
        this.codeDrawn = new CodeDrawnBlocks(textures, colours, baked);
        this.packTextures = packTextures;
    }

    /**
     * Works out how a block looks, and adds it to the {@link #looks()}, along with its models,
     * faces, and textures.
     *
     * @return The look's index.
     */
    int add(BlockState state) {
        final var tints = new Indexed<String>();
        final var variants = addVariants(state, tints);
        return packLooks.add(new AssetPack.Look(
            variants,
            tints.items(),
            sides(side -> state.canOcclude() && Block.isFaceFull(state.getFaceOcclusionShape(side), side)),
            sides(side -> isHiddenByItself(state, side))
        ));
    }

    /**
     * Every look of the blocks so far.
     */
    List<AssetPack.Look> looks() {
        return packLooks.items();
    }

    /**
     * Every model of the blocks so far, as the indexes of its faces.
     */
    List<List<Integer>> models() {
        return packModels.items();
    }

    /**
     * Every face of the blocks so far.
     */
    List<AssetPack.Face> faces() {
        return packFaces.items();
    }

    private List<AssetPack.Variant> addVariants(BlockState state, Indexed<String> tints) {
        final var model = baked.getBlockStateModel(state);
        final var blockTints = colours.getTintSources(state).stream().map(source -> Tints.of(source, state)).toList();
        final var codeDrawnFaces = codeDrawn.faces(state, packTextures, tints);

        final var weights = new LinkedHashMap<Integer, Integer>();
        final var rolls = rolls(model);
        for (var i = 0; i < rolls; i++) {
            final var parts = parts(model, new Roll(i, rolls));
            final var faces = Faces.of(state, parts, packTextures, tints, blockTints);
            faces.addAll(codeDrawnFaces);
            // A model that's more likely comes up more than once
            weights.merge(addModel(faces), 1, Integer::sum);
        }
        return weights.entrySet().stream()
            .map(entry -> new AssetPack.Variant(entry.getValue(), entry.getKey()))
            .toList();
    }

    private int addModel(List<AssetPack.Face> faces) {
        final var indexes = new ArrayList<Integer>();
        for (final var face : faces) {
            indexes.add(packFaces.add(face));
        }
        return packModels.add(indexes);
    }

    // How many rolls it takes to see everything a model can look like
    private static int rolls(BlockStateModel model) {
        final var roll = new Roll(0, 1);
        parts(model, roll);
        return roll.outcomes();
    }

    private static List<BlockStateModelPart> parts(BlockStateModel model, Roll roll) {
        final var parts = new ArrayList<BlockStateModelPart>();
        model.collectParts(roll, parts);
        return parts;
    }

    // Some blocks only do this when they're joined up (e.g. glass panes), which depends on the
    // state of the one next to them. One that's joined to this side is always in a state that would
    // hide it, so it's enough that there is one.
    private static boolean isHiddenByItself(BlockState state, Direction side) {
        return state.getBlock().getStateDefinition().getPossibleStates().stream()
            .anyMatch(other -> state.skipRendering(other, side));
    }

    private static List<String> sides(Predicate<Direction> condition) {
        return Stream.of(Direction.values()).filter(condition).map(Direction::getName).toList();
    }
}
