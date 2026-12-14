# Changes and imports share one path

Every chunk the connector sends goes the same way, whether a player changed it or it's part of an
import of the whole world. The connector keeps a set of the chunks waiting to be sent, not a list of
every change, so a chunk that changes a thousand times in a second (e.g. from TNT) is still only
sent once. Every few seconds, it takes a batch from the set, up to a limit.

Changes go first, and an import only uses what's left of the limit, so a map stays live during one.
The limit drops when the server is struggling to keep up with its ticks. Only copying a chunk's
blocks happens on the server's main thread. Working out which are visible, and sending them, happens
on another.

An import goes through every chunk that's been explored, and never generates new ones. It runs by
itself when a map is new, carries on after a restart, and can be started with a command.

## Considered Options

- **Sending each change as it happens**: it's the most live, but a big explosion or a large edit
  would flood the service just when the server is busiest.
- **Imports reading the world's files on their own**: the server wouldn't be involved, but there'd
  be two ways of reading chunks to keep the same.
