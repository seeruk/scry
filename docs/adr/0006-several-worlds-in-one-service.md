# Several worlds in one service

A service shows the maps of several worlds, e.g. each season of a server, along with worlds that
are no longer played. Each world has its own maps, clocks, asset pack, and biomes, kept apart in
what's stored and in the service's addresses, so one world's can't affect another's. The page lists
the worlds, newest first, and loads a world's asset pack when it switches to it.

The service's config lists the worlds, with an ID, a name, and a key for each. A connector says
which world it's sending for, and the service only takes what it sends if the key is that world's,
so one server can't send for another's world. A world that's no longer played can be archived: its
connector is refused, and the page leaves out what needs its server to be running, e.g. the time on
the server.

## Consequences

- Adding a world means changing the service's config, and restarting it.
- Every address, and everything stored, says which world it's for.
- Each world's asset pack is made by its own connector, so an older world keeps the models and
  textures it was played with, including any custom ones from its resource packs.

## Considered Options

- **One server for each service**: nothing would have to say which world it's for, but a new season
  would need a new service, and older worlds couldn't be shown next to the newest.
- **Servers, with worlds under them**: e.g. Cubic Oasis, with each season under it. A server would
  have to be named and kept somewhere apart from its connectors, which come and go with its worlds,
  and a world's name can already say which server it was on.
