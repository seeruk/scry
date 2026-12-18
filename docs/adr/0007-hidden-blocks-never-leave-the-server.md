# Hidden blocks never leave the server

The connector only sends the service blocks that can be seen on a map, and the service keeps nothing
else. Anyone can read what their browser is sent, whether or not the page draws it, so leaving
hidden blocks out is what keeps buried ores, deep caves, and sealed bases secret. An owner can still
add a map that shows them (see ADR 0011).

The same goes for anything else that's hidden, e.g. a player that an op's hidden completely (see
ADR 0017). What's in chests and other containers is never sent either.

It also keeps storage small. On natural terrain, a full region's visible blocks come to 0.7 to
1.3 MB, where all of its blocks would be about 5 MB.

## Consequences

- When a block is broken, the blocks behind it can become visible, including in the next chunk, so
  the connector sends those too.
- Changing what counts as hidden means sending the world again from the server.

## Considered Options

- **The service taking them out**, as this ADR first had it: the service could keep every block, and
  change what counts as hidden without sending the world again, but it'd store several times as
  much, and have everyone's secrets on it.
- **Sending everything, and only drawing what's visible**: simplest, but a visitor could read the
  rest, or change the page to draw it.
