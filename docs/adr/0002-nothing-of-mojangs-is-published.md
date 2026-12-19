# Nothing of Mojang's is published

Nothing we publish has any of Mojang's files in it, or anything made from them. That covers the
repo, its test data, releases, and container images. Each server owner's copy of Scry downloads the
game's files from Mojang instead, and only once they've turned on a setting that says they accept
the Minecraft EULA. It's off by default, and no asset pack is made without it. It's in the
connector's config, as the connector is what downloads the files (see ADR 0003), so it's only asked
for once.

Mojang's terms let us share our own code, but not their textures, models, or code. A map still
shows its visitors the game's textures, which the terms don't say is allowed, but the files come
from Mojang, to someone who's agreed to the terms. BlueMap works the same way.

## Consequences

- The asset pack made from the game (see ADR 0003) counts as Mojang's, so we can't make one for each
  version and share it. It's made again for each install.
- Tests that need the game's files download them, or are skipped.
- Every jar the connector's build makes, and every jar inside one, is checked for the game's files
  in CI, with `tools/check-jars.sh`.

## Considered Options

- **Sharing a ready-made asset pack for each game version**: much easier to set up, but it'd be
  handing out Mojang's textures and models.
- **Having visitors' browsers download the textures from Mojang**: their server allows it, but every
  visitor would be downloading from it, and they haven't agreed to anything.
