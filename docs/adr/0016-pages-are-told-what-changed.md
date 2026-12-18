# Pages are told what changed

Each page keeps one stream open to the service, with server-sent events, for the world it shows.
The service says on it which tiles have changed, and which reliefs once they've been made again. A
page only loads again what it has, or what's on screen and was unexplored, and leaves the rest.
Tiles it has that are off screen are loaded again when they're next on it.

The service only counts a tile as changed if a chunk in it is different from what it had, so
importing a world again doesn't make every page load every tile again. It keeps when each tile and
relief last changed in memory, and reads when they changed before it started from the times of their
files, the first time a page asks. A page that reconnects says when it last heard of a change, and
is told about everything that's changed since, even if the service has restarted in between.

A page closes its stream while it's hidden. Over HTTP/1.1, browsers only open 6 connections to a
site, so a few hidden tabs could stop the one in front from loading anything. It catches up when
it's shown again.

Changed tiles wait for the tiles that are needed for what's on screen, and a tile that changes
again before it's asked for is only built once. So a slower device shows changes later, not
everything later.

## Considered Options

- **Asking for changes every few seconds**: it's simpler, and works through anything, but every
  page would ask even when nothing changes, and changes would only be as live as the asking.
- **WebSockets**: they go both ways, which isn't needed, and need more from proxies.
- **Sending the changed chunks themselves**: every page would get every change in the world, when
  most of it isn't on screen, and a page builds whole tiles anyway.
- **Keeping the last few minutes of changes in memory, numbered**: a page that missed more, or
  missed a restart, would have to check everything it has.
