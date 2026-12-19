package dev.seeruk.scry.api.internal;

import static org.junit.jupiter.api.Assertions.assertEquals;

import dev.seeruk.scry.api.Layer;
import dev.seeruk.scry.api.ScryLayers;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class LayerStoreTest {
    // The store is shared by the whole game, so each test starts with it empty, and stops listening
    // once it's done.

    private final AtomicInteger changes = new AtomicInteger();
    private Runnable stopListening;

    @BeforeEach
    void listen() {
        LayerStore.clear();
        stopListening = LayerStore.listen(changes::incrementAndGet);
    }

    @AfterEach
    void stop() {
        stopListening.run();
        LayerStore.clear();
    }

    @Test
    void keepsEachModsLayersInTheOrderTheyWereFirstSet() {
        ScryLayers.set(layer("first:layer", "First"));
        ScryLayers.set(layer("second:layer", "Second"));
        ScryLayers.set(layer("first:layer", "First again"));

        assertEquals(List.of(layer("first:layer", "First again"), layer("second:layer", "Second")), LayerStore.all());
        assertEquals(3, changes.get());
    }

    @Test
    void onlyRunsListenersWhenSomethingChanges() {
        ScryLayers.set(layer("mod:layer", "Layer"));
        ScryLayers.set(layer("mod:layer", "Layer"));
        ScryLayers.remove("mod:other");

        assertEquals(1, changes.get());
    }

    @Test
    void removesLayers() {
        ScryLayers.set(layer("mod:layer", "Layer"));
        ScryLayers.set(layer("mod:other", "Other"));
        ScryLayers.remove("mod:layer");

        assertEquals(List.of(layer("mod:other", "Other")), LayerStore.all());
        assertEquals(3, changes.get());
    }

    @Test
    void clearsEveryLayer() {
        ScryLayers.set(layer("mod:layer", "Layer"));
        LayerStore.clear();
        LayerStore.clear();

        assertEquals(List.of(), LayerStore.all());
        assertEquals(2, changes.get());
    }

    @Test
    void stopsRunningAListenerOnceItsStopped() {
        stopListening.run();
        ScryLayers.set(layer("mod:layer", "Layer"));

        assertEquals(0, changes.get());
    }

    private static Layer layer(String id, String name) {
        return new Layer(id, name, List.of());
    }
}
