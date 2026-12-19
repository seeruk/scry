# The status's format

A status is what's live on a server: whether it's running, the time on its clocks, and the players
who can be shown. The connector sends one every second, and the service passes it on to pages.

## From the connector

The connector sends a status every `seconds_between_sends` in its config's `status`, from 0.25 to
10 seconds, and one last one when the server's stopping, with `running` as false:

```
PUT /connector/worlds/<world>/status
Authorization: Bearer <key>
Content-Type: application/json
```

```json
{
  "format": 1,
  "running": true,
  "clocks": [{"id": "minecraft:overworld", "ticks": 6000.5, "ticks_per_second": 20}],
  "players": [
    {
      "id": "57eaf18c-29d5-3f89-8d99-61bdb8d74279",
      "name": "SeerUK",
      "colour": "#33d6b4",
      "skin": "http://textures.minecraft.net/texture/1a4af718455d4aab528e7a61f86fa25e6a369d1768dcb13f7df319a713eb810b",
      "place": {"dimension": "minecraft:overworld", "x": 120.5, "y": 64, "z": -31.25},
      "stats": {"health": 20, "max_health": 20, "absorption": 0, "armour": 7}
    }
  ]
}
```

`format` is the version of the status's format, which is 1 here. The service replies with 415 if
it doesn't read that version, saying the newest one it does. The status can be up to 1 MB, and the
service replies with 400 if any of it is wrong, e.g. a player whose `id` isn't a UUID in lower case,
a `colour` that isn't like `#33d6b4`, or more than 32 stats.

The last status, as the server's stopping, has no `clocks` or `players`. The service stops the
clocks it had where they've got to.

A clock's `ticks` is the time since it started, and `ticks_per_second` is how fast it's going,
which is 0 if it's stopped, e.g. by a game rule.

`players` is left out if players aren't shown at all, or if the connector couldn't read who's
hidden, and is empty if nobody who can be shown is on.
A player that an op's hidden completely isn't in it. For each player:

| Field | What it means |
| --- | --- |
| `id` | Their UUID |
| `name` | Their name |
| `colour` | The colour that the game's locator bar shows them in |
| `skin` | Where their skin is on Mojang's texture server. It's left out if they have none of their own |
| `place` | Their dimension, and where their feet are in it. It's left out if they can't be shown on a map |
| `stats` | How they're doing, as named numbers. It's left out if there's no `place`, or stats aren't shown |

Players are left without a `place` if they're spectators, invisible, hidden from the map by an op,
or in a dimension with no map. The `stats` are `health` and `absorption`, in half hearts,
`max_health`, and `armour`, in armour points. More can be added, so ignore any you don't know.

The colour's the one set with `/waypoint`, if there is one, and otherwise the game's own, from
their UUID.

The service takes up to 4 of a world's statuses at once, e.g. after they've been held up on the way,
then one every 250 ms. It replies to any more with 429, with how many seconds to wait in
`Retry-After`. The connector sends nothing more until then.

## To pages

The service keeps each world's latest status in memory. Pages get it on the stream of events that
they keep open for changes, from `GET /worlds/<world>/events` (see
[ADR 0016](adr/0016-pages-are-told-what-changed.md)), when it's opened, and whenever it changes.
An archived world has no stream, as nothing in it changes:

```
event: status
data: {"online": true, "clocks": [...], "players": [...]}
```

A world's `online` until its server's stopping, or there's been no status from it for 10 seconds.
Until the connector's sent one, it's offline. While it's offline, it has no `players`, and its
clocks are where they were when it stopped, with `ticks_per_second` as 0. Each clock's `ticks` has
been moved on by how long it's been since the connector sent it.

`players` is left out if players aren't shown, by the connector's config or the service's. Each is
as the connector sent them, without `skin`, which is replaced by their `face`:

```json
{"id": "57eaf18c-…", "name": "SeerUK", "colour": "#33d6b4", "face": "1a4af718…", "place": {…}, "stats": {…}}
```

`face` is left out if the player has no skin of their own, and there's no asset pack yet to give
them one of the game's. The `stats` are left out if the service's config doesn't show them.

## Faces

Each player's face is an 8 by 8 PNG, as it is in the game:

```
GET /worlds/<world>/faces/<face>
```

A `face` is the hash at the end of their skin's address, or `default-<number>` for the default skin
that the game gives them, from those in [the asset pack](asset-pack.md). The game picks it from
their UUID's `hashCode()` in Java, modulo how many there are. Browsers keep each face for a day, as
a skin's face never changes, and the default skins' faces only change with the asset pack.

The service only fetches skins from `textures.minecraft.net`, and only for a player in the latest
status, then keeps their face. It replies with 404 for a face that it doesn't have, and can't make.

A face is made as the game draws a head from the front. The face is at 8, 8 on the skin, with no see
through pixels, and the hat layer at 40, 8 goes over it. A skin that's 64 by 32, from before skins
had a second layer, has its hat layer left out if none of the area from 32, 0 to 64, 32 can be seen
through.
