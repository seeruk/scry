package dev.seeruk.scry.exporter.game;

import net.minecraft.client.renderer.rendertype.RenderType;
import net.minecraft.client.renderer.texture.atlas.SpriteSource;
import net.minecraft.client.renderer.texture.atlas.SpriteSourceList;
import net.minecraft.client.resources.DefaultPlayerSkin;
import net.minecraft.client.resources.model.BlockStateModelLoader;
import net.minecraft.client.resources.model.ClientItemInfoLoader;
import net.minecraft.client.resources.model.ModelManager;
import net.minecraft.client.resources.model.ResolvedModel;
import net.minecraft.client.resources.model.UnbakedModel;
import net.minecraft.resources.Identifier;
import net.minecraft.server.packs.resources.ResourceManager;
import net.minecraft.world.entity.player.PlayerSkin;

import java.lang.reflect.AccessibleObject;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.stream.Stream;

/**
 * The parts of the game that are private, but that the asset exporter can't do without. They're the
 * first place to look when a new version of the game breaks it.
 */
final class Internals {
    private Internals() {}

    @SuppressWarnings("unchecked")
    static Map<Identifier, UnbakedModel> loadBlockModels(ResourceManager resources, Executor executor) {
        final var loading = call(ModelManager.class, null, "loadBlockModels", resources, executor);
        return ((CompletableFuture<Map<Identifier, UnbakedModel>>) loading).join();
    }

    /**
     * Works out which models each block's models are based on.
     */
    static ResolvedModels resolveModels(
        Map<Identifier, UnbakedModel> models,
        BlockStateModelLoader.LoadedModels blockStates
    ) {
        final var items = new ClientItemInfoLoader.LoadedClientInfos(Map.of());
        final var resolved = call(ModelManager.class, null, "discoverModelDependencies", models, blockStates, items);
        @SuppressWarnings("unchecked")
        final var resolvedModels = (Map<Identifier, ResolvedModel>) call(resolved.getClass(), resolved, "models");
        return new ResolvedModels(resolvedModels, (ResolvedModel) call(resolved.getClass(), resolved, "missing"));
    }

    record ResolvedModels(Map<Identifier, ResolvedModel> models, ResolvedModel missing) {}

    @SuppressWarnings("unchecked")
    static List<SpriteSource> sources(SpriteSourceList list) {
        return (List<SpriteSource>) field(list, "sources");
    }

    /**
     * The texture that something's drawn with, when it isn't from an atlas.
     */
    static Optional<Identifier> texture(RenderType type) {
        final var setup = field(type, "state");
        final var textures = (Map<?, ?>) field(setup, "textures");
        // Only End portals have two, which are the sky, and the stars that cover most of it
        final var texture = textures.containsKey("Sampler1") ? textures.get("Sampler1") : textures.get("Sampler0");
        return Optional.ofNullable(texture).map(binding -> (Identifier) field(binding, "location"));
    }

    /**
     * The skins that the game gives players who have none of their own, in the order that it picks
     * them from.
     */
    static List<PlayerSkin> defaultSkins() {
        return List.of((PlayerSkin[]) field(DefaultPlayerSkin.class, null, "DEFAULT_SKINS"));
    }

    private static Object call(Class<?> owner, Object target, String name, Object... arguments) {
        final var method = Stream.of(owner.getDeclaredMethods())
            .filter(candidate -> candidate.getName().equals(name))
            .filter(candidate -> candidate.getParameterCount() == arguments.length)
            .findFirst()
            .orElseThrow(() -> new IllegalStateException(owner.getName() + " has no method called " + name));
        return get(method, () -> method.invoke(target, arguments));
    }

    private static Object field(Object target, String name) {
        return field(target.getClass(), target, name);
    }

    // The target's null for a static field
    private static Object field(Class<?> owner, Object target, String name) {
        try {
            final var field = owner.getDeclaredField(name);
            return get(field, () -> field.get(target));
        } catch (NoSuchFieldException e) {
            throw new IllegalStateException(owner.getName() + " has no field called " + name, e);
        }
    }

    private static Object get(AccessibleObject member, Getter getter) {
        member.setAccessible(true);
        try {
            return getter.get();
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("Couldn't use " + member, e);
        }
    }

    private interface Getter {
        Object get() throws ReflectiveOperationException;
    }
}
