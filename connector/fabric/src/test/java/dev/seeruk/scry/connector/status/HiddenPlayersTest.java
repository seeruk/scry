package dev.seeruk.scry.connector.status;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

public class HiddenPlayersTest {
    private static final UUID ALEX = UUID.fromString("57eaf18c-29d5-3f89-8d99-61bdb8d74279");
    private static final UUID SAM = UUID.fromString("9d4e7a01-5c33-3b1e-a2f7-0c6b8e1d2f40");

    @TempDir
    private Path folder;

    @Test
    void startsWithNobodyHidden() throws IOException {
        final var hidden = HiddenPlayers.read(folder.resolve("hidden-players.json"));

        assertEquals(List.of(), hidden.all());
        assertEquals(Optional.empty(), hidden.wayOf(ALEX));
    }

    @Test
    void keepsWhosHiddenAndHow() throws IOException {
        final var file = folder.resolve("scry/hidden-players.json");
        final var hidden = HiddenPlayers.read(file);
        hidden.hide(SAM, "Sam", HiddenPlayers.Way.COMPLETELY);
        hidden.hide(ALEX, "alex", HiddenPlayers.Way.FROM_MAP);
        hidden.stop();

        final var read = HiddenPlayers.read(file);
        assertEquals(Optional.of(HiddenPlayers.Way.FROM_MAP), read.wayOf(ALEX));
        assertEquals(Optional.of(HiddenPlayers.Way.COMPLETELY), read.wayOf(SAM));
        assertEquals(List.of("alex", "Sam"), read.all().stream().map(HiddenPlayers.Hidden::name).toList());
    }

    @Test
    void changesHowAPlayersHiddenWhenTheyreHiddenAgain() throws IOException {
        final var hidden = HiddenPlayers.read(folder.resolve("hidden-players.json"));
        hidden.hide(ALEX, "alex", HiddenPlayers.Way.FROM_MAP);
        hidden.hide(ALEX, "alex", HiddenPlayers.Way.COMPLETELY);
        hidden.stop();

        assertEquals(Optional.of(HiddenPlayers.Way.COMPLETELY), hidden.wayOf(ALEX));
        assertEquals(1, hidden.all().size());
    }

    @Test
    void showsPlayersAgain() throws IOException {
        final var file = folder.resolve("hidden-players.json");
        final var hidden = HiddenPlayers.read(file);
        hidden.hide(ALEX, "alex", HiddenPlayers.Way.FROM_MAP);
        hidden.show(ALEX);
        hidden.stop();

        assertEquals(Optional.empty(), hidden.wayOf(ALEX));
        assertEquals(Optional.empty(), HiddenPlayers.read(file).wayOf(ALEX));
    }

    @Test
    void failsWithAWayToHideThatDoesNotExist() throws IOException {
        final var file = Files.writeString(
            folder.resolve("hidden-players.json"),
            "{\"players\": [{\"id\": \"" + ALEX + "\", \"name\": \"alex\", \"hidden\": \"mostly\"}]}"
        );

        assertThrows(IOException.class, () -> HiddenPlayers.read(file));
    }
}
