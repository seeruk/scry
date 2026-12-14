package dev.seeruk.scry.exporter.game;

import net.minecraft.client.renderer.Sheets;
import net.minecraft.client.renderer.texture.SpriteLoader;
import net.minecraft.client.renderer.texture.TextureAtlas;
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.client.resources.model.sprite.SpriteGetter;
import net.minecraft.client.resources.model.sprite.SpriteId;
import net.minecraft.data.AtlasIds;
import net.minecraft.resources.Identifier;
import net.minecraft.server.packs.resources.ResourceManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.awt.image.BufferedImage;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;

/**
 * The textures that blocks are drawn with. Any that are missing, or can't be read, are replaced
 * with the game's purple and black squares, as they would be in the game.
 */
final class Textures implements SpriteGetter {
    private static final Logger LOGGER = LoggerFactory.getLogger(Textures.class);

    // The atlases that blocks use, by the texture that the game would put them in
    private static final Map<Identifier, Identifier> ATLASES = Map.of(
        TextureAtlas.LOCATION_BLOCKS, AtlasIds.BLOCKS,
        Sheets.BANNER_SHEET, AtlasIds.BANNER_PATTERNS,
        Sheets.CHEST_SHEET, AtlasIds.CHESTS,
        Sheets.DECORATED_POT_SHEET, AtlasIds.DECORATED_POT,
        Sheets.SHULKER_SHEET, AtlasIds.SHULKER_BOXES
    );

    private static final int MISSING_SIZE = 16;
    private static final int MISSING_PURPLE = 0xFFF800F8;
    private static final int MISSING_BLACK = 0xFF000000;

    private final ResourceManager resources;
    private final Map<Identifier, Map<Identifier, TextureAtlasSprite>> atlases = new HashMap<>();
    private final Map<Identifier, Sprite> files = new HashMap<>();
    private final Sprite missing;

    Textures(ResourceManager resources) {
        this.resources = resources;
        this.missing = missing();
        ATLASES.forEach((location, id) -> atlases.put(location, loadAtlas(location, id)));
    }

    /**
     * The atlas of blocks' textures, in the form that the game makes models from.
     */
    SpriteLoader.Preparations blocks() {
        final var sprites = atlases.get(TextureAtlas.LOCATION_BLOCKS);
        return new SpriteLoader.Preparations(
            MISSING_SIZE, MISSING_SIZE, 0, missing, sprites, CompletableFuture.completedFuture(null)
        );
    }

    @Override
    public TextureAtlasSprite get(SpriteId id) {
        final var atlas = atlases.get(id.atlasLocation());
        if (atlas == null) {
            throw new IllegalStateException("Blocks weren't expected to use the atlas " + id.atlasLocation());
        }
        return atlas.getOrDefault(id.texture(), missing);
    }

    /**
     * A texture that isn't in an atlas, by its file, e.g. {@code textures/entity/bed/red.png}.
     */
    Sprite file(Identifier file) {
        return files.computeIfAbsent(file, key -> {
            final var name = key.withPath(path -> path.replaceAll("^textures/|\\.png$", ""));
            return make(name, () -> Sprite.read(key, name, resources.getResourceOrThrow(key))).orElse(missing);
        });
    }

    private Map<Identifier, TextureAtlasSprite> loadAtlas(Identifier location, Identifier id) {
        final var sprites = new HashMap<Identifier, TextureAtlasSprite>();
        AtlasSources.makers(resources, location, id).forEach((name, maker) ->
            make(name, maker).ifPresent(sprite -> sprites.put(name, sprite)));
        return sprites;
    }

    private static Optional<Sprite> make(Identifier name, Sprite.Maker maker) {
        try {
            return Optional.of(maker.make());
        } catch (IOException | RuntimeException e) {
            LOGGER.warn("Couldn't make the texture {}: {}", name, e.getMessage());
            return Optional.empty();
        }
    }

    private static Sprite missing() {
        final var image = new BufferedImage(MISSING_SIZE, MISSING_SIZE, BufferedImage.TYPE_INT_ARGB);
        for (var y = 0; y < MISSING_SIZE; y++) {
            for (var x = 0; x < MISSING_SIZE; x++) {
                final var isPurple = x < MISSING_SIZE / 2 ^ y < MISSING_SIZE / 2;
                image.setRGB(x, y, isPurple ? MISSING_PURPLE : MISSING_BLACK);
            }
        }
        final var name = Identifier.withDefaultNamespace("missingno");
        return Sprite.still(TextureAtlas.LOCATION_BLOCKS, name, image);
    }
}
