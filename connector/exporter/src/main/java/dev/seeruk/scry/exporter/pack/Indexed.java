package dev.seeruk.scry.exporter.pack;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A list with no duplicates, for things that are referred to by their index.
 */
public final class Indexed<T> {
    private final Map<T, Integer> indexes = new LinkedHashMap<>();

    /**
     * Adds an item, unless there's an equal one already.
     *
     * @return The item's index.
     */
    public int add(T item) {
        final var existing = indexes.putIfAbsent(item, indexes.size());
        return existing == null ? indexes.size() - 1 : existing;
    }

    public List<T> items() {
        return List.copyOf(indexes.keySet());
    }
}
