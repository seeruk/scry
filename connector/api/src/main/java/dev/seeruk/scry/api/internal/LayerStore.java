package dev.seeruk.scry.api.internal;

import dev.seeruk.scry.api.Layer;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Every layer that mods have set, for Scry's connectors to send. Mods use
 * {@link dev.seeruk.scry.api.ScryLayers} instead.
 */
public final class LayerStore {
    // By ID, in the order they were first set
    private static final Map<String, Layer> LAYERS = new LinkedHashMap<>();
    private static final List<Runnable> LISTENERS = new CopyOnWriteArrayList<>();

    private LayerStore() {}

    /**
     * Sets a layer, replacing any with the same ID, which keeps its place in the order, then runs
     * the listeners if it's changed.
     *
     * @param layer The layer to set.
     */
    public static void set(Layer layer) {
        Objects.requireNonNull(layer, "layer");
        final Layer replaced;
        synchronized (LAYERS) {
            replaced = LAYERS.put(layer.id(), layer);
        }
        if (!layer.equals(replaced)) {
            runListeners();
        }
    }

    /**
     * Removes the layer with an ID, if there is one, then runs the listeners if there was.
     *
     * @param id The layer's ID.
     */
    public static void remove(String id) {
        Objects.requireNonNull(id, "id");
        final Layer removed;
        synchronized (LAYERS) {
            removed = LAYERS.remove(id);
        }
        if (removed != null) {
            runListeners();
        }
    }

    /**
     * Removes every layer, e.g. when a server stops, then runs the listeners if there were any.
     */
    public static void clear() {
        final boolean had;
        synchronized (LAYERS) {
            had = !LAYERS.isEmpty();
            LAYERS.clear();
        }
        if (had) {
            runListeners();
        }
    }

    /**
     * Returns every layer, in the order they were first set.
     *
     * @return The layers.
     */
    public static List<Layer> all() {
        synchronized (LAYERS) {
            return List.copyOf(LAYERS.values());
        }
    }

    /**
     * Runs a listener each time a layer's set, removed, or cleared, on the thread that changed it,
     * until it's stopped.
     *
     * @param listener What to run.
     * @return Stops running the listener.
     */
    public static Runnable listen(Runnable listener) {
        Objects.requireNonNull(listener, "listener");
        LISTENERS.add(listener);
        return () -> LISTENERS.remove(listener);
    }

    private static void runListeners() {
        for (final var listener : LISTENERS) {
            listener.run();
        }
    }
}
