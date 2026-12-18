package dev.seeruk.scry.connector.sending;

import it.unimi.dsi.fastutil.longs.LongSet;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.Identifier;
import net.minecraft.resources.ResourceKey;
import net.minecraft.world.level.Level;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ChangedChunksTest {
    // Made here, as `Level`'s own need the game to be started
    private static final ResourceKey<Level> OVERWORLD = dimension("overworld");
    private static final ResourceKey<Level> NETHER = dimension("the_nether");

    @Test
    void keepsEachChunkOnce() {
        final var changed = new ChangedChunks();
        changed.add(OVERWORLD, 1);
        changed.add(OVERWORLD, 1);
        changed.add(OVERWORLD, 2);
        changed.add(OVERWORLD, 1);
        changed.add(NETHER, 1);

        assertEquals(
            Map.of(OVERWORLD, LongSet.of(1, 2), NETHER, LongSet.of(1)),
            changed.takeAll().chunks()
        );
    }

    @Test
    void addsTheLastChunkAgainOnceTheChunksAreTaken() {
        final var changed = new ChangedChunks();
        changed.add(OVERWORLD, 1);
        changed.takeAll();
        changed.add(OVERWORLD, 1);

        assertEquals(Map.of(OVERWORLD, LongSet.of(1)), changed.takeAll().chunks());
    }

    private static ResourceKey<Level> dimension(String name) {
        return ResourceKey.create(Registries.DIMENSION, Identifier.withDefaultNamespace(name));
    }
}
