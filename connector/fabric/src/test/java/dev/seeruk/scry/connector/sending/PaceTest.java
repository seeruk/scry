package dev.seeruk.scry.connector.sending;

import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.assertEquals;

public class PaceTest {
    private static final Pace PACE = new Pace(100);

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

    @Test
    void keepsSendsTheirUsualTimeApartWhenTheServerIsNotBusy() {
        assertEquals(Duration.ofSeconds(2), Pace.between(Duration.ofSeconds(2), 0.5));
    }

    @Test
    void spreadsSendsOutAsTheServerGetsBusier() {
        assertEquals(Duration.ofSeconds(40), Pace.between(Duration.ofSeconds(2), 1));
    }
}
