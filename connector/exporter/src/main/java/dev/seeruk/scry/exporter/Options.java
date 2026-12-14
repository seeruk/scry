package dev.seeruk.scry.exporter;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/**
 * What the asset exporter's been asked to do.
 *
 * @param eulaAccepted Whether the Minecraft EULA has been accepted.
 * @param gameFiles The folder Minecraft's files are kept in, so they're only downloaded once.
 * @param resourcePacks Resource packs to use, with the top one first, like the game's own list.
 * @param output The asset pack to write.
 */
record Options(boolean eulaAccepted, Path gameFiles, List<Path> resourcePacks, Path output) {
    static final String USAGE = """
        Usage: java -jar exporter.jar --accept-eula [options] <asset pack to write>

          --accept-eula            You accept the Minecraft EULA (https://aka.ms/MinecraftEULA).
                                   Needed, as this downloads Minecraft from Mojang.
          --game-files <folder>    Where to keep Minecraft's files (default: game-files)
          --resource-pack <pack>   A resource pack to use, as a zip or a folder. Give this more than
                                   once to use several, with the top one first.
        """;

    static Options parse(String... args) {
        var eulaAccepted = false;
        var gameFiles = Path.of("game-files");
        final var resourcePacks = new ArrayList<Path>();
        Path output = null;

        for (var i = 0; i < args.length; i++) {
            switch (args[i]) {
                case "--accept-eula" -> eulaAccepted = true;
                case "--game-files" -> gameFiles = Path.of(valueAfter(args, i++));
                case "--resource-pack" -> resourcePacks.add(Path.of(valueAfter(args, i++)));
                default -> {
                    if (args[i].startsWith("--")) {
                        throw new IllegalArgumentException("There's no option called " + args[i]);
                    }
                    if (output != null) {
                        throw new IllegalArgumentException("Only one asset pack can be written at a time");
                    }
                    output = Path.of(args[i]);
                }
            }
        }

        if (output == null) {
            throw new IllegalArgumentException("Where to write the asset pack is missing");
        }
        return new Options(eulaAccepted, gameFiles, List.copyOf(resourcePacks), output);
    }

    private static String valueAfter(String[] args, int option) {
        if (option + 1 == args.length) {
            throw new IllegalArgumentException(args[option] + " needs a value after it");
        }
        return args[option + 1];
    }
}
