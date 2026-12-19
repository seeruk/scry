package dev.seeruk.scry.api;

import dev.seeruk.scry.api.internal.LayerStore;

/**
 * The layers that mods put on Scry's maps. Each mod sets its own layers whenever they change, from
 * any thread, and Scry sends every mod's layers to its service. Anyone who can see the maps can see
 * what's in them, so leave out anything that's secret.
 *
 * <p>Layers are only kept while the game runs, and are forgotten when a server stops, so set them
 * each time a server starts, e.g. once the mod has loaded what's in them.
 */
public final class ScryLayers {
    private ScryLayers() {}

    /**
     * Sets a layer, replacing any with the same ID.
     *
     * @param layer The layer to set.
     */
    public static void set(Layer layer) {
        LayerStore.set(layer);
    }

    /**
     * Removes the layer with an ID, if there is one.
     *
     * @param id The layer's ID, e.g. {@code seers-resource-zones:zones}.
     */
    public static void remove(String id) {
        LayerStore.remove(id);
    }
}
