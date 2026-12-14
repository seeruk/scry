package dev.seeruk.scry.connector.imports;

import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.assertEquals;

public class ImportPaceTest {
    private static final ImportPace PACE = new ImportPace(100);

    @Test
    void waitsForWhatIsLeftOfTheTime() {
        assertEquals(Duration.ofMillis(400), PACE.pauseAfter(50, Duration.ofMillis(100), 0.1));
    }

    @Test
    void doesNotWaitWhenItIsAlreadyTooSlow() {
        assertEquals(Duration.ZERO, PACE.pauseAfter(50, Duration.ofSeconds(2), 0.1));
    }

    @Test
    void slowsDownAsTheServerGetsBusier() {
        assertEquals(Duration.ofSeconds(1), PACE.pauseAfter(50, Duration.ZERO, 0.8));
    }

    @Test
    void neverStopsCompletely() {
        assertEquals(Duration.ofSeconds(10), PACE.pauseAfter(50, Duration.ZERO, 3));
    }
}
