package dev.seeruk.scry.connector.world;

import net.minecraft.network.chat.Component;
import net.minecraft.world.level.block.AbstractBannerBlock;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Utilities for finding the named banners that can be seen on a map.
 */
final class Banners {
    /** The most characters of a name that are sent, including the "…" that longer ones end in. */
    static final int MAX_NAME_LENGTH = 50;

    private Banners() {}

    /**
     * Finds the chunk's named banners whose blocks are visible, in the order of its blocks.
     *
     * @param chunk The chunk, with its banners' names.
     * @param blocks The chunk's visible blocks.
     */
    static List<VisibleBanner> visible(ChunkCopy chunk, List<VisibleBlock> blocks) {
        final var banners = new ArrayList<VisibleBanner>();
        if (chunk.bannerNames().isEmpty()) {
            return banners;
        }
        for (var i = 0; i < blocks.size(); i++) {
            final var block = blocks.get(i);
            if (!(block.state().getBlock() instanceof AbstractBannerBlock banner)) {
                continue;
            }
            final var pos = chunk.pos().getBlockAt(block.x(), block.y(), block.z());
            final var name = Optional.ofNullable(chunk.bannerNames().get(pos)).flatMap(Banners::shownName);
            if (name.isPresent()) {
                banners.add(new VisibleBanner(i, banner.getColor().getSerializedName(), name.get()));
            }
        }
        return banners;
    }

    /**
     * A banner's name as plain text, trimmed, and cut to {@link #MAX_NAME_LENGTH}, or empty if
     * nothing's left once it's trimmed.
     */
    static Optional<String> shownName(Component name) {
        final var text = name.getString().strip();
        if (text.isEmpty()) {
            return Optional.empty();
        }
        if (text.codePointCount(0, text.length()) <= MAX_NAME_LENGTH) {
            return Optional.of(text);
        }
        final var end = text.offsetByCodePoints(0, MAX_NAME_LENGTH - 1);
        return Optional.of(text.substring(0, end).stripTrailing() + "…");
    }
}
