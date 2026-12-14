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

An import goes a tile at a time on one thread, starting around the world's spawn, up to 100 chunks a
second by default. Once the server's using 60% of the time it has for each tick, the limit starts to
drop, down to a twentieth of it when there's no time left.

Chunks that are already loaded are copied from memory, as their saved copies can be out of date. An
import reads the rest with the game's own code, but without loading them into the world, so they
take next to nothing from the main thread. Everything after that is the same for both.

I tried both ways on copies of four worlds, from 1.20.1, 1.20.6, 1.21.1, and 26.4, with nobody
online. Every block was the same either way, other than a few that changed while the server ran
(e.g. flowing water). The numbers for loading leave out the 1.21.1 world, as some of it was loaded
already:

|                             | Reading           | Loading, 8 at once |
| --------------------------- | ----------------- | ------------------ |
| Chunks a second             | 1,000 to 12,000   | 250 to 930         |
| Main thread, for each chunk | No more than idle | 0.5 to 2 ms        |
| Longest tick                | 6 ms              | 38 ms              |

I tried the finished import on a server with 2 cores, a 2 GB heap, and 592 cows, with the 1.20.6
world. Ticks took about 12 ms, with or without an import, and it got through 290 chunks a second
with no limit. Speeding up the ticks until there was no time left slowed it down from 100 chunks a
second to under 10.

## Consequences

- Which blocks are visible in a chunk depends on the 8 chunks around it, so the connector needs
  those too. Without them, 28% to 78% of chunks had some wrong.
- 26.4 marks every chunk from an older version as only partly generated until it's next loaded, so
  the connector has to go by the status the chunk had before. Otherwise, an import would leave out
  most of an older world.
- Those chunks' biomes need finishing too, which the game's code can do without loading them. About
  0.1% of blocks get a different biome than they would in the game, nearly all within 2 blocks of a
  chunk's edge, where the game's own answer depends on which chunk it upgrades first.
- The connector works out light from blocks (e.g. torches) itself, for every chunk. The game throws
  away the light saved by versions before about 1.21.9, and what's saved can be missing light from
  the chunks next to it. Mine matched the game's on all 830,000 lit blocks I compared in the three
  older worlds, and took up to 2 ms a chunk.

## Considered Options

- **Sending each change as it happens**: it's the most live, but a big explosion or a large edit
  would flood the service just when the server is busiest.
- **Imports reading the world's files on their own**: the server wouldn't be involved, but there'd
  be two ways of reading chunks to keep the same.
- **Imports loading chunks into the world**: it's how the game normally reads them, and upgrades old
  ones fully, but it's slower, and every chunk is work for the main thread.
