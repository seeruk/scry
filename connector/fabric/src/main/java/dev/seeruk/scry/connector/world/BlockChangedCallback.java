package dev.seeruk.scry.connector.world;

import net.fabricmc.fabric.api.event.Event;
import net.fabricmc.fabric.api.event.EventFactory;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerLevel;

/**
 * Called on the server's main thread when the game tells players' clients that a block has changed,
 * whether or not any players are near it. It's called for a lot of blocks, e.g. every block that an
 * explosion breaks, so it must be quick.
 */
@FunctionalInterface
public interface BlockChangedCallback {
    Event<BlockChangedCallback> EVENT = EventFactory.createArrayBacked(
        BlockChangedCallback.class,
        callbacks -> (level, pos) -> {
            for (final var callback : callbacks) {
                callback.onBlockChanged(level, pos);
            }
        }
    );

    /**
     * @param level The dimension that the block is in.
     * @param pos Where the block is.
     */
    void onBlockChanged(ServerLevel level, BlockPos pos);
}
