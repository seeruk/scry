package dev.seeruk.scry.api;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;
import java.util.OptionalInt;
import org.junit.jupiter.api.Test;

class LayerTest {
    @Test
    void hasNoColourOfItsOwnUnlessItsGivenOne() {
        final var layer = new Layer("seers-resource-zones:zones", "Resource zones", List.of());
        assertEquals(OptionalInt.empty(), layer.colour());
        assertEquals(OptionalInt.of(0xe8801a), layer.withColour(0xe8801a).colour());
    }

    @Test
    void mustHaveAnIdLikeTheGames() {
        assertDoesNotThrow(() -> new Layer("some_mod:claims/towns", "Towns", List.of()));
        assertThrows(IllegalArgumentException.class, () -> new Layer("claims", "Claims", List.of()));
        assertThrows(IllegalArgumentException.class, () -> new Layer("Mod:Claims", "Claims", List.of()));
        assertThrows(NullPointerException.class, () -> new Layer(null, "Claims", List.of()));
    }

    @Test
    void cannotHaveANameThatsTooLong() {
        assertDoesNotThrow(() -> new Layer("mod:claims", "a".repeat(50), List.of()));
        assertThrows(IllegalArgumentException.class, () -> new Layer("mod:claims", "a".repeat(51), List.of()));
    }

    @Test
    void mustHaveAColourThatsRgb() {
        final var layer = new Layer("mod:claims", "Claims", List.of());
        assertDoesNotThrow(() -> layer.withColour(0xffffff));
        assertThrows(IllegalArgumentException.class, () -> layer.withColour(0x1000000));
        assertThrows(IllegalArgumentException.class, () -> layer.withColour(-1));
    }
}
