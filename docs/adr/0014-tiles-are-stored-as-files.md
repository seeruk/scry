# Tiles are stored as files

The service splits each map into tiles of 8 by 8 chunks, and stores each as its own file, in folders
for each map and region, much as the game stores its worlds. A tile is stored exactly as it's sent,
so serving one is only sending a file, and browsers and proxies can cache it. Starting a map again
just means deleting its folder.

Nothing has to be loaded ahead of time, as a tile's path comes from its coordinates. The service
only keeps what's live in memory (e.g. players), so a bigger world needs more disk, but not more
memory than a small one.

Tiles of that size average about 34 KB, so a changed chunk only means rewriting a small file. It's
written beside the old one, then swapped in, so nobody's ever sent half a tile.

## Considered Options

- **SQLite**: in a test with 24,000 tiles (about 10,000 by 10,000 blocks), it was faster, but both
  were far faster than needed. Reading a tile took 17 µs from a file and 8 µs from SQLite, and
  replacing one took 175 µs and 10 µs. Files are simpler to serve, look at, and delete.
- **A file for each chunk**: most are under 1 KB, but still take up a whole block on the disk, so a
  region with 803 of its chunks took up 3.3 MB, not 0.6 MB.
- **A file for each region**: there'd be fewer files, but every change would rewrite about 0.7 MB,
  and send it to everyone looking at it.
