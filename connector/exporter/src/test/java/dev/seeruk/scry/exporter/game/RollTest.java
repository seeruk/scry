package dev.seeruk.scry.exporter.game;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;

public class RollTest {
    @Test
    void countsTheRollsThatSeeEveryOutcome() {
        final var roll = new Roll(0, 1);
        assertEquals(1, roll.outcomes());

        roll.nextInt(4);
        roll.nextInt(2);
        assertEquals(4, roll.outcomes());

        roll.nextInt(3);
        assertEquals(12, roll.outcomes());
    }

    @Test
    void seesEveryCombinationOfUnrelatedChoices() {
        final var counting = new Roll(0, 1);
        counting.nextInt(4);
        counting.nextInt(6);

        final var combinations = IntStream.range(0, counting.outcomes())
            .mapToObj(i -> new Roll(i, counting.outcomes()))
            .map(roll -> List.of(roll.nextInt(4), roll.nextInt(6)))
            .collect(Collectors.toSet());
        assertEquals(4 * 6, combinations.size());
    }

    @Test
    void picksEachOutcomeInTurn() {
        assertArrayEquals(new int[]{0, 1, 2, 3}, IntStream.range(0, 4).map(i -> new Roll(i, 4).nextInt(4)).toArray());
        assertArrayEquals(new int[]{0, 0, 1, 1}, IntStream.range(0, 4).map(i -> new Roll(i, 4).nextInt(2)).toArray());
    }
}
