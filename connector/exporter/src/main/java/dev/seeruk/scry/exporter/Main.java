package dev.seeruk.scry.exporter;

import java.io.IOException;
import java.lang.reflect.InvocationTargetException;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;

/**
 * Makes an asset pack from Minecraft's files. The game isn't on the classpath to begin with, so
 * nothing in this package can use its classes.
 */
public final class Main {
    private Main() {}

    public static void main(String[] args) throws Exception {
        System.exit(run(args));
    }

    /**
     * Makes the asset pack that the arguments ask for.
     *
     * @return The exit code, which is only 0 if it was made.
     */
    static int run(String... args) throws Exception {
        final Options options;
        try {
            options = Options.parse(args);
        } catch (IllegalArgumentException e) {
            System.err.println(e.getMessage() + "\n\n" + Options.USAGE);
            return 2;
        }
        if (!options.eulaAccepted()) {
            System.err.println("The Minecraft EULA has to be accepted first, with --accept-eula. "
                + "It's at https://aka.ms/MinecraftEULA");
            return 2;
        }

        try {
            export(new GameFiles(GameFiles.VERSIONS, options.gameFiles()).download(gameVersion()), options);
        } catch (IOException e) {
            System.err.println("Couldn't make the asset pack: " + e);
            return 1;
        }
        return 0;
    }

    private static String gameVersion() throws IOException {
        final var properties = new Properties();
        try (final var in = Main.class.getResourceAsStream("/exporter.properties")) {
            properties.load(in);
        }
        return properties.getProperty("minecraft");
    }

    // Runs the export in a class loader with the game in it. It only shares Java's own classes with
    // this one, so the libraries in our jar can't clash with the game's.
    private static void export(List<Path> game, Options options) throws Exception {
        final var urls = new ArrayList<URL>();
        for (final var jar : game) {
            urls.add(jar.toUri().toURL());
        }
        urls.add(Main.class.getProtectionDomain().getCodeSource().getLocation());

        try (final var loader = new URLClassLoader(urls.toArray(URL[]::new), ClassLoader.getPlatformClassLoader())) {
            // Some libraries look for their own files with the thread's class loader
            Thread.currentThread().setContextClassLoader(loader);
            loader.loadClass("dev.seeruk.scry.exporter.game.Export")
                .getMethod("run", List.class, Path.class)
                .invoke(null, options.resourcePacks(), options.output());
        } catch (InvocationTargetException e) {
            throw e.getCause() instanceof Exception cause ? cause : e;
        }
    }
}
