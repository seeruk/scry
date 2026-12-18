package dev.seeruk.scry.connector.world;

import net.fabricmc.fabric.api.gametest.v1.GameTest;
import net.minecraft.core.BlockPos;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.world.level.block.Blocks;

import java.util.concurrent.ConcurrentHashMap;

public class BlockChangedCallbackGameTest {
    @GameTest
    public void isCalledWhenABlockChanges(GameTestHelper helper) {
        final var pos = helper.absolutePos(new BlockPos(1, 1, 1));
        final var changed = ConcurrentHashMap.<BlockPos>newKeySet();
        // Callbacks can't be taken away, so this one stays for every other test too
        BlockChangedCallback.EVENT.register((_, at) -> changed.add(at.immutable()));

        helper.setBlock(1, 1, 1, Blocks.SPONGE);

        helper.succeedWhen(() -> helper.assertTrue(changed.contains(pos), "Wasn't called for the block"));
    }
}
