package dev.seeruk.scry.api;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class RectangleTest {
    @Test
    void coversAChunksBlocks() {
        assertEquals(new Rectangle(0, 0, 15, 15), Rectangle.chunk(0, 0));
        assertEquals(new Rectangle(-32, 16, -17, 31), Rectangle.chunk(-2, 1));
    }

    @Test
    void coversTheBlocksBetweenTwoCornersInEitherOrder() {
        assertEquals(new Rectangle(-5, 2, 10, 7), Rectangle.between(10, 2, -5, 7));
        assertEquals(new Rectangle(-5, 2, 10, 7), Rectangle.between(-5, 7, 10, 2));
    }

    @Test
    void canBeOneBlock() {
        assertEquals(new Rectangle(3, 4, 3, 4), Rectangle.between(3, 4, 3, 4));
    }

    @Test
    void cannotBeBackToFront() {
        assertThrows(IllegalArgumentException.class, () -> new Rectangle(1, 0, 0, 0));
        assertThrows(IllegalArgumentException.class, () -> new Rectangle(0, 1, 0, 0));
    }
}
