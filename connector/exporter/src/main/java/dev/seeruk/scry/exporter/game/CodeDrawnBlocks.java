package dev.seeruk.scry.exporter.game;

import com.mojang.blaze3d.vertex.PoseStack;
import dev.seeruk.scry.exporter.pack.AssetPack;
import dev.seeruk.scry.exporter.pack.Indexed;
import net.minecraft.client.color.block.BlockColors;
import net.minecraft.client.model.Model;
import net.minecraft.client.model.geom.EntityModelSet;
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.block.BlockModelRenderState;
import net.minecraft.client.renderer.block.BuiltInBlockModels;
import net.minecraft.client.renderer.block.LoadedBlockModels;
import net.minecraft.client.renderer.block.model.BlockDisplayContext;
import net.minecraft.client.renderer.block.model.BlockModel;
import net.minecraft.client.renderer.block.model.CompositeBlockModel;
import net.minecraft.client.renderer.block.model.ConditionalBlockModel;
import net.minecraft.client.renderer.block.model.properties.conditional.IsXmas;
import net.minecraft.client.renderer.rendertype.RenderType;
import net.minecraft.client.resources.model.ModelBakery;
import net.minecraft.world.level.block.state.BlockState;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The models, or parts of models, that the game draws with code, as there's no file for them.
 * Chests and bells' bells are both like this.
 */
final class CodeDrawnBlocks {
    private final Textures textures;
    private final Map<BlockState, BlockModel> models;

    CodeDrawnBlocks(Textures textures, BlockColors colours, ModelBakery.BakingResult baked) {
        this.textures = textures;
        final var codeDrawn = new HashMap<BlockState, BlockModel.Unbaked>();
        BuiltInBlockModels.createBlockModels(colours).forEach((state, model) -> {
            // The game joins these with the block's ordinary model. The rest only change how
            // ordinary models are placed, e.g. when they're held.
            if (model instanceof CompositeBlockModel.Unbaked both) {
                codeDrawn.put(state, withoutChristmas(both.custom()));
            }
        });
        this.models = new LoadedBlockModels(codeDrawn, EntityModelSet.vanilla(), textures, null)
            .bake(baked::getBlockStateModel, baked.missingModels().block(), Runnable::run)
            .join();
    }

    // Chests look like presents at Christmas, but an asset pack is used all year
    private static BlockModel.Unbaked withoutChristmas(BlockModel.Unbaked model) {
        if (model instanceof ConditionalBlockModel.Unbaked either && either.property() instanceof IsXmas) {
            return either.onFalse();
        }
        return model;
    }

    /**
     * Gets the faces that the game draws with code for a block, which is none for most blocks, and
     * adds their textures and tints to the pack's.
     *
     * @param state The block.
     * @param packTextures Where to add the faces' textures.
     * @param tints Where to add the faces' tints.
     */
    List<AssetPack.Face> faces(BlockState state, Indexed<Sprite> packTextures, Indexed<String> tints) {
        final var model = models.get(state);
        if (model == null) {
            return List.of();
        }

        final var drawing = new BlockModelRenderState();
        model.update(drawing, state, BlockDisplayContext.create(), 0);
        final var collector = new Collector(packTextures, tints);
        drawing.submit(new PoseStack(), collector.asGameCollector(), 0, 0, 0);
        return collector.faces;
    }

    // Draws what the game asks for straight away, where the game would've kept it for later. It
    // asks through an interface with many methods, only a few of which are used for blocks.
    private final class Collector implements InvocationHandler {
        private final List<AssetPack.Face> faces = new ArrayList<>();
        private final Indexed<Sprite> packTextures;
        private final Indexed<String> tints;

        Collector(Indexed<Sprite> packTextures, Indexed<String> tints) {
            this.packTextures = packTextures;
            this.tints = tints;
        }

        SubmitNodeCollector asGameCollector() {
            final var type = SubmitNodeCollector.class;
            return (SubmitNodeCollector) Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type}, this);
        }

        @Override
        public Object invoke(Object proxy, Method method, Object[] arguments) throws Throwable {
            if (method.getName().equals("order")) {
                return proxy;
            }
            // These fill in what's been left out, then call one of the others
            if (method.isDefault()) {
                return InvocationHandler.invokeDefault(proxy, method, arguments);
            }

            switch (method.getName()) {
                case "submitModel" -> drawModel(arguments);
                case "submitCustomGeometry" -> drawCustomGeometry(arguments);
                default -> throw new UnsupportedOperationException(
                    "Blocks weren't expected to be drawn with " + method.getName()
                );
            }
            return null;
        }

        @SuppressWarnings("unchecked")
        private void drawModel(Object[] arguments) {
            final var model = (Model<Object>) arguments[0];
            final var pose = (PoseStack) arguments[2];
            final var colour = (int) arguments[6];
            final var texture = arguments[7] instanceof Sprite sprite ? sprite : texture((RenderType) arguments[3]);

            final var recorder = new FaceRecorder(texture, packTextures, tints);
            model.resetPose();
            model.setupAnim(arguments[1]);
            model.renderToBuffer(pose, recorder, 0, 0, colour);
            faces.addAll(recorder.finish());
        }

        private void drawCustomGeometry(Object[] arguments) {
            final var pose = (PoseStack) arguments[0];
            final var geometry = (SubmitNodeCollector.CustomGeometryRenderer) arguments[2];

            final var recorder = new FaceRecorder(texture((RenderType) arguments[1]), packTextures, tints);
            geometry.render(pose.last(), recorder);
            faces.addAll(recorder.finish());
        }

        private Sprite texture(RenderType type) {
            return Internals.texture(type)
                .map(textures::file)
                .orElseThrow(() -> new IllegalStateException("There's no texture for " + type));
        }
    }
}
