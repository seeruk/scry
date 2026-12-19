package dev.seeruk.scry.api;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class AreaTest {
    private static final List<Rectangle> CHUNK = List.of(Rectangle.chunk(0, 0));

    @Test
    void canHaveADescription() {
        final var area = new Area("minecraft:overworld", "Zone", CHUNK).withDescription("Reset monthly");
        assertEquals(Optional.of("Reset monthly"), area.description());
    }

    @Test
    void countsEachCodePointInItsNameAsOneCharacter() {
        assertDoesNotThrow(() -> new Area("minecraft:overworld", "\uD83D\uDDFA".repeat(50), CHUNK));
        assertThrows(IllegalArgumentException.class, () -> new Area("minecraft:overworld", "a".repeat(51), CHUNK));
    }

    @Test
    void cannotHaveADescriptionThatsTooLong() {
        final var area = new Area("minecraft:overworld", "Zone", CHUNK);
        assertDoesNotThrow(() -> area.withDescription("a".repeat(200)));
        assertThrows(IllegalArgumentException.class, () -> area.withDescription("a".repeat(201)));
    }

    @Test
    void cannotHaveABlankNameOrDescription() {
        assertThrows(IllegalArgumentException.class, () -> new Area("minecraft:overworld", " ", CHUNK));
        final var area = new Area("minecraft:overworld", "Zone", CHUNK);
        assertThrows(IllegalArgumentException.class, () -> area.withDescription(""));
    }

    @Test
    void mustBeInADimensionWithAnId() {
        assertThrows(IllegalArgumentException.class, () -> new Area("overworld", "Zone", CHUNK));
        assertThrows(IllegalArgumentException.class, () -> new Area("Minecraft:Overworld", "Zone", CHUNK));
    }

    @Test
    void mustCoverSomething() {
        assertThrows(IllegalArgumentException.class, () -> new Area("minecraft:overworld", "Zone", List.of()));
    }

    @Test
    void keepsItsRectanglesAsTheyWereGiven() {
        final var rectangles = new ArrayList<>(CHUNK);
        final var area = new Area("minecraft:overworld", "Zone", rectangles);
        rectangles.add(Rectangle.chunk(1, 0));
        assertEquals(CHUNK, area.rectangles());
    }
}
