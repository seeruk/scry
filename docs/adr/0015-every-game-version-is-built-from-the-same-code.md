# Every game version is built from the same code

The connector reads chunks with the game's own code (ADR 0004), so it's built for each version of
the game that Scry supports. Every version is built from one copy of the code in `connector/`, with
Stonecutter. Where a version needs different code, both are kept side by side, in `//?` comments
that Stonecutter switches between. The code in git is always as it is for one version, the
`vcsVersion` in `settings.gradle.kts`, which is the newest one that's released. Switching versions
rewrites the code in place, so commits are only made with that version active.

Each line of the game (e.g. 26.4) gets one jar for each platform, built for the line's first
version, and named for both, e.g. `scry-fabric-0.1.0+26.4.jar`. The line's later versions are built
and tested too, but only to check that its jar still works on them. If it doesn't, the line is split
there. There's one version of Scry (see ADR 0020), and every jar is released from `main`. The
service and the page don't depend on the game version, and every version draws the same maps.

Scry starts with 26.4, and older versions are added later, where they can be. Each tries to have
every feature, but an older version can go without one if it has to, and newer versions are never
held back by older ones.

The asset exporter uses the game's code too, so it's built for each version in the same way, and
each connector has the one for its own version.

Each platform has a Stonecutter branch of its own (a Gradle project with its own `src/`), and uses
its own APIs, e.g. Fabric's events and commands. What doesn't depend on a platform is shared, and
where platforms differ, each gets its own adapter or copy of the code, not a layer over all of them.
For now there's only Fabric, so everything's in its branch, and only `ScryConnector` and
`BlockChangedCallback` use Fabric's API. When a second platform comes, what doesn't depend on Fabric
moves to a `common` branch.

## Consequences

- `./gradlew build` builds and tests every version, so it takes longer with each one. Game tests
  start a whole server, so at most 4 run at once.
- A line's jar is only checked on its later versions by building and testing the same code for them,
  not by running the jar itself. A change that only breaks compiled code (e.g. a method's return
  type) could slip through, though that's rare within a line.
- On a line's later versions, the asset pack is still made from the files of its first version.

## Considered Options

- **A shared module, and a module for each version**, with what differs behind interfaces: most of
  the connector uses the game, so it'd either be copied for each version, or be hidden behind a lot
  of interfaces.
- **A copy of the code for each version**, in folders or git branches: it's simple, but every fix
  has to be made in each copy.
- **A layer over every platform** (e.g. Architectury): there'd be one API for all of them, but it
  hides how each one really behaves, which has caused odd bugs in other mods.
