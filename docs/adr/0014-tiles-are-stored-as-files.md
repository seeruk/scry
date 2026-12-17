# Tiles are stored as files

The service splits each map into tiles of 8 by 8 chunks, and stores each as its own file, in folders
for each map and region, much as the game stores its worlds. A tile is stored as it's served, so
serving one is only sending a file, and browsers and proxies can cache it. Starting a map again just
means deleting its folder.

Browsers check that each tile they've kept is still the same before using it, going by a hash of
the file. Importing a map again only changes the files of tiles that are different, so nobody has to
download the rest again.

Nothing has to be loaded ahead of time, as a tile's path comes from its coordinates. The service
only keeps what's live in memory (e.g. players), so a bigger world needs more disk, but not more
memory than a small one.

Each file is a message in the format that the connector sends chunks in (see
`docs/chunk-format.md`), with every chunk that the tile has. That way, there's only one format to
describe, and for the service and the page to read.

On cave maps, the service also works out the passages through each chunk's sections as it arrives,
which the page needs for cave culling, and stores them with the chunk. They only depend on the
chunk, so they're worked out once, not by every visitor's browser for every tile it loads. They
make tiles under 1% bigger once they're zipped. The connector leaves them out, as it does as little
as it can (see ADR 0004).

Tiles of that size average 35 to 60 KB, so a changed chunk only means rewriting a small file. It's
written beside the old one, then swapped in, so nobody's ever sent half a tile.

## Considered Options

- **SQLite**: in a test with 24,000 tiles (about 10,000 by 10,000 blocks), it was faster, but both
  were far faster than needed. Reading a tile took 17 µs from a file and 8 µs from SQLite, and
  replacing one took 175 µs and 10 µs. Files are simpler to serve, look at, and delete.
- **A file for each chunk**: most are under 1 KB, but still take up a whole block on the disk, so a
  region with 803 of its chunks took up 3.3 MB, not 0.6 MB.
- **A file for each region**: there'd be fewer files, but every change would rewrite about 0.7 MB,
  and send it to everyone looking at it.
- **A format only for tiles**, with each kind of thing grouped for the whole tile, not for each
  chunk: they'd be 6% smaller, but it'd be another format to keep.
- **The page finding passages**: it took a worker about 25 ms for each tile, on top of about 50 ms
  for its mesh, and several times that on an iPad.
- **A file of passages for each tile**: tiles would be as the connector sends them, but every tile
  of a cave map would need another request.
- **Brotli or Zstandard instead of gzip**: tiles would be up to 16% smaller, but browsers only take
  Brotli over HTTPS, and not all of them take Zstandard. Brotli also took about 50 times as long.
