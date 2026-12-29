# Changelog

What's changed in each version of Scry, for its connectors and its service, which share a version
(see ADR 0020).

## 0.1.7

### Connector

- Updated the mod icon background colour to `#6BA145` for better contrast.

### Service

- Updated the web favicon to a symbol-only `#6BA145` icon cropped to its artwork bounds.
- Updated the touch icon background colour to `#6BA145` for better contrast.
- Added icon metadata to `release-meta.json` for mods.seeruk.dev.

## 0.1.6

### Connector

- Updated the mod icon colour to match the web interface's accent colour.

### Service

- Updated the web favicon colour to match the web interface's accent colour.

## 0.1.5

### Connector

- Updated the mod icon to match the new `earth` icon.

### Service

- Updated the web favicon and touch icon to match the new `earth` icon.

## 0.1.4

### Connector

- Added a mod icon matching the service's crystal-ball map icon.

### Service

- Added `scryd -formats`, which prints the supported connector format versions as JSON.
- Releases now include `release-meta.json` (covering connector jars, `scryd` archives, the container
  image digest, and supported format versions), and `scry-api` publishes a GitHub Release alongside
  Maven Central.

## 0.1.3

### Connector

- Nothing's changed since 0.1.2.

### Service

- The frame rate options in the page's settings say how many frames a second they really draw, as
  a screen may not show frames at the rate that's picked, e.g. 72 instead of 60 on one at 144 Hz.
- Who you're following is shown beside the world, rather than in the middle of the top, and the
  Banners and Players buttons only have their icons and counts on screens up to 1200px wide, so
  they fit on phones on their side.

## 0.1.2

### Connector

- Nothing's changed since 0.1.1.

### Service

- The page has an icon, a crystal ball with a map in it, for browsers' tabs and bookmarks, and
  for the Home Screen on iPhones and iPads.
- Uses much less CPU as players change things. The reliefs above one that comes out the same
  aren't made again, and reliefs are compressed more quickly, though they're about a tenth bigger.

## 0.1.1

### Connector

- Nothing's changed since 0.1.0.

### Service

- The page's tab is named after the world that's shown, e.g. "Cubic Oasis: Season 2 · Scry".

## 0.1.0

The first release, for Fabric servers on 26.4 and 26.4.1, with `scryd` for Linux, macOS, and
Windows, and a container image.

### Connector

- Sends the service what can be seen of each map in its config, each a surface or cave map of any
  dimension, including mods' (the Overworld, the Nether, and the End to start with). It imports
  what's already there a little at a time, then sends changes as they happen. Blocks that can't be
  seen never leave the server.
- Makes what maps are drawn with from the game's own files, once you've accepted the Minecraft EULA
  in its config.
- Sends the time of day, the players that are online (unless they're hidden with `/scry players`),
  and named banners.
- Comes with an API, `scry-api`, for other mods to put areas on maps, e.g. Resource Zones' zones.

### Service

- Keeps the maps of several worlds, each from its own connector, and serves them to pages, telling
  them what's changed as it happens.
- The page draws maps in the browser like the game, from above or at an angle, from close up out
  to the whole world. Day and night follow the server's clock, and caves that daylight doesn't
  reach are blacked out.
- Players, named banners, and mods' areas are shown in layers that can be switched on and off.
  Pointing at one, or tapping it, shows its name.
- The page's address holds the world, map, place, and view, so a link to it shows just what you
  were looking at.
