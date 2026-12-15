# Models come from the game's own code

The asset exporter gets Scry's models by running the game client's code, without a window, and
saving what it would have drawn in our own format: each block state's faces, with their corners,
textures, and colours. The client already knows how to turn its files into models, so we never copy
those rules, or keep up with them as they change.

Some blocks have no model files, as the client draws them in code (e.g. chests, shulker boxes,
banners, and heads). Those go through one interface in the client, so an implementation of our own
records their faces too. I tried this with 26.4: it made models for about 37,700 block states in
three seconds, including all 86 of the blocks drawn in code.

The connector comes with the asset exporter, and runs it as a process of its own when the server
starts with a different version of the game, or different resource packs. It then sends the asset
pack to the service. The server already has the right version of Java, so the service doesn't need
any. It takes about 7 seconds on one core, and 500 MB of memory, after downloading about 110 MB the
first time. Owners whose servers can't do that can make one on another machine, and give it to the
service themselves.

It doesn't use any native code, as the client's native libraries don't cover every server (there are
none for Linux on ARM, e.g. a Raspberry Pi). The client only needs them for textures, so we read
those with Java instead, and make the ones that a resource pack cuts out of others, or recolours.
What it makes is in the format that `docs/asset-pack.md` describes.

It loads the game's files as the client does, so it can load resource packs over them too. Owners
list the ones they want in the connector's config, and the asset pack is made with their textures
and models.

## Consequences

- It needs the client and its libraries, which are downloaded from Mojang (see ADR 0002).
- It relies on the client's internals, so a new game version can break it until it's updated.
- Fluids aren't covered, as their shape depends on the blocks around them, so we work that out
  ourselves. Nor is anything that comes from a block's own data, e.g. a sign's text.
- Blocks added by mods aren't covered yet, as the asset exporter would have to load the mods to know
  about them, so maps leave them out. A debug mode on the page will show them with the game's purple
  and black texture instead. What a resource pack does to items and entities isn't covered either,
  as maps don't show them.

## Considered Options

- **Reading the game's model files ourselves**: there'd be no Java needed, but we'd have to copy the
  client's rules for inheritance, rotation, and multipart blocks, and blocks drawn in code aren't in
  the files at all.
- **Owners always making the asset pack themselves**: nothing extra would run on the server, but
  they'd have to do it again after every update, and new blocks wouldn't be drawn until they did.
- **The service running the asset exporter**: nothing extra would run on the server here either, but
  the service would need Java, and to be told the game's version and resource packs.
- **Making models by hand for the blocks drawn in code**: what I'd expected to need, until it turned
  out that the client gives us all of them.
