# Players come in a status

The connector sends the service a status every second: whether the server's running, the time on
its clocks, and the players who can be shown, with where they are. The service only keeps the
latest in memory, and passes it on to pages over the stream they already have open for changes (see
ADR 0016). A world is offline once its server says it's stopping, or after 10 seconds with no
status, e.g. if it's crashed. Its clocks stand still then, and it has no players.

Only ops can hide players, in one of two ways. Hidden from the map, a player's listed with nothing
about where they are, as if they were invisible. Hidden completely, they're never sent, so visitors
can't tell that they're on at all (see ADR 0007). Players can't hide themselves for now, as the
owner decides what the map's for. The game's own ways of hiding carry over too, so spectators and
invisible players are listed without where they are, as they are in the game's list of players.
So are players in a dimension with no map that visitors can see, as which dimensions there are
could be the owner's secret.

Players are drawn with their faces. The service fetches each skin once, only from Mojang's texture
server, and keeps the face, so visitors' browsers never contact Mojang, and a connector can't make
the service fetch anything else. A player with no skin of their own gets the default one that the
game would give them, from the asset pack, as those are Mojang's files (see ADR 0002).

## Consequences

- A world's statuses come from one connector, so the service refuses any that come more often than
  every 250 ms, and the connector waits as long as it's told.
- What's sent about each player can grow, e.g. their stats, without breaking older pages, as each
  stat is a named value that a page can ignore.
- Pages show players a second behind, gliding each from where they were to where they are.

## Considered Options

- **Sending players on their own, as they change**: each would arrive sooner, but players move all
  the time, and the clocks and whether the server's online would still need a message of their own.
- **Pages asking for the status every second**: it's simpler, but every page would ask whether or
  not anything had changed, and they already have a stream open.
- **Letting players hide themselves**: they'd have more say, but the owner may want everyone shown,
  e.g. for an event. It can be added later.
- **Fetching faces in visitors' browsers**: it's simpler, but every visitor would contact Mojang,
  and a connector could point them anywhere.
- **The same marker for everyone**: nothing would be fetched, but players are much easier to tell
  apart by their faces.
