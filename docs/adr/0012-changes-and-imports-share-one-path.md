# Changes and imports share one path

Every chunk the connector sends goes the same way, whether a player changed it or it's part of an
import of the whole world. It's read with the rest of its tile and the chunks around it, so a
chunk always comes out the same, whichever way it's sent.

The connector notices changes where the game tells players' clients that a block has changed, and
when a chunk is first generated. It keeps a set of the chunks that have changed, not a list of
every change, so a chunk that changes a thousand times in a second (e.g. from TNT) only counts once.
Every 2 seconds, it reads the tiles that those chunks are in, or are at the edge of, up to 4 of
them, and sends the chunks that are different from when it last sent them. A tile isn't read again
for 10 seconds, so a chunk that never stops changing (e.g. with a redstone clock) costs very little.

One thread sends everything, so chunks reach the service in the order they were read, and an import
can never send an older copy of a chunk after a change. Changes are sent between an import's tiles,
and the import only uses the time that's left, so a map stays live during one. Both slow down when
the server is struggling to keep up with its ticks. Only copying a chunk's blocks happens on the
server's main thread. Working out which are visible, and sending them, happens on another.

The connector keeps the time of the oldest change it hasn't sent yet in the world's folder. When the
server starts, it reads when each chunk was last saved from the headers of the region files, and
counts every chunk saved since then as changed. That covers a crash, and the server running without
the connector, along with a restart, as the map only goes as far as what the game saved.

An import goes through every chunk that's been explored, and never generates new ones. It runs by
itself when a map is new, carries on after a restart, and can be started with a command.

An import goes a tile at a time, starting around the dimension's spawn, up to 100 chunks a second by
default. Once the server's using 60% of the time it has for each tick, the limit starts to drop,
down to a twentieth of it when there's no time left. Changes wait longer between sends in the
same way.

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

- Which blocks are visible in a chunk depends on the chunks around it, so the connector needs
  those too. Without them, 28% to 78% of chunks had some wrong. What can be seen from the sky at an
  angle can reach further, across the whole of a tile, so a change can change any chunk of the
  tiles it's read with.
- Blocks are shown as they really are, e.g. lit furnaces and powered redstone, so they change the
  map as they turn on and off, along with the light they give off.
- The game only tells clients about changes in chunks that are ticking, so a change in one that
  isn't (e.g. at the edge of what's loaded, which is rare) can wait until the chunk next changes,
  or the map's imported again.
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
- **Reading a changed chunk with only the chunks around it**: it'd copy fewer chunks, but what can
  be seen from the sky would depend on how far the reading reached, so a change and an import could
  disagree about the same chunk.
- **Showing blocks that turn on and off (e.g. furnaces) as if they were off**: busy chunks would
  change less, but some servers light them for decoration, and the light they give off would be
  missing.
- **Saving the set of changes when the server stops**: it'd miss changes from a crash, or from
  running without the connector, which the region files' save times cover.
- **Imports reading the world's files on their own**: the server wouldn't be involved, but there'd
  be two ways of reading chunks to keep the same.
- **Imports loading chunks into the world**: it's how the game normally reads them, and upgrades old
  ones fully, but it's slower, and every chunk is work for the main thread.
