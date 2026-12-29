# Hosting Scry

How to set Scry up for a Minecraft server that people play on. There are two parts to it:

- The **connector**, a mod on the Minecraft server, which sends what can be seen on its maps.
- The **service**, which stores the maps and serves them to visitors. It can be on the same
  machine as the Minecraft server, or another.

The maps are public ([ADR 0008](adr/0008-the-map-is-public.md)), so anyone with the service's
address can see them, with no sign-in. Think about what's shown before sharing it, e.g. players,
their health, named banners, other mods' areas, and cave maps, and see
[what visitors see](#what-visitors-see) for how to turn each off.

## What you need

- A Fabric server on 26.4 or 26.4.1, with [Fabric API](https://modrinth.com/mod/fabric-api) and
  Fabric Loader 0.20.1 or newer. It runs on Java 25.
- A machine for the service, on Linux, macOS, or Windows, that visitors can reach. It doesn't need
  much: the maps are drawn in visitors' browsers, so it mostly serves files.
- A domain name and a reverse proxy, for HTTPS, if the service is reached over the internet.

## Getting Scry

Download both parts from the [latest release](https://github.com/seeruk/scry/releases/latest), and
[check them](../README.md#checking-a-release) if you'd like to:

- The connector's jar for your server's line of the game, e.g. `scry-fabric-0.1.0+26.4.jar` for
  26.4 or 26.4.1.
- `scryd` for the machine the service runs on, e.g. `scryd-0.1.0-linux-amd64.tar.gz` for most Linux
  servers. It's everything the service needs, in one file, with the page built in. You can run
  [its container image](#with-the-container-image) instead.

To build them yourself, see how in the [connector's README](../connector/README.md) and the
[service's README](../service/README.md).

## Setting up the service

Unpack `scryd`'s archive in a folder of its own, e.g. `/opt/scry`, and copy its `config.dist.yml`
to `config.yml` next to it, as its comments say what each setting does:

```bash
mkdir -p /opt/scry
tar -xzf scryd-0.1.0-linux-amd64.tar.gz -C /opt/scry --strip-components=1
cp /opt/scry/config.dist.yml /opt/scry/config.yml
```

A world needs an ID, a name, and a key, which is a secret that its connector sends to say which
world it is:

```yaml
http:
  # Only the reverse proxy can reach it on this machine
  address: "127.0.0.1:8080"

storage:
  path: /opt/scry/data

worlds:
  - id: my-world
    name: "My World"
    key: "change-this-to-a-long-secret"
```

Make a key with e.g. `openssl rand -hex 32`. It can't have spaces in it, and each world needs a key
of its own.

Then run it:

```bash
./scryd -config=/opt/scry/config.yml
```

It logs as JSON, or as plain text when it's run in a terminal, and stops cleanly on `SIGTERM` or
`SIGINT`. On Linux, a systemd unit keeps it running, e.g. in `/etc/systemd/system/scry.service`, as
a user called `scry` who owns the folder:

```ini
[Unit]
Description=Scry
After=network-online.target
Wants=network-online.target

[Service]
User=scry
WorkingDirectory=/opt/scry
ExecStart=/opt/scry/scryd -config=/opt/scry/config.yml
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then start it with `systemctl enable --now scry`. Restart it after changing its config.

On macOS, run `./scryd -config=/path/to/config.yml` from a `launchd` plist (or terminal), and on
Windows, run `scryd.exe -config=config.yml` via a scheduled task or service wrapper such as NSSM.

### With the container image

The service's image is `ghcr.io/seeruk/scry`, for amd64 and arm64. It's tagged with each version,
e.g. `0.1.0`, each minor version, e.g. `0.1`, for its newest patch, and `latest`. It reads its
config from `/etc/scry/config.yml`, and keeps the maps in `/data`, so mount both, as in this
example for Docker Compose:

```yaml
services:
  scry:
    image: ghcr.io/seeruk/scry:0.1
    restart: unless-stopped
    ports:
      # Only the reverse proxy can reach it on this machine
      - "127.0.0.1:8080:8080"
    volumes:
      - ./config.yml:/etc/scry/config.yml:ro
      - scry-data:/data

volumes:
  scry-data:
```

It always listens on port 8080, and keeps the maps in `/data`, whatever `http` and `storage` say in
the config. It runs as user 65532, so a folder mounted at `/data` in place of a volume has to be
theirs, e.g. after `chown 65532:65532 data`.

## Putting it behind a reverse proxy

The connector sends its key with everything, so use HTTPS for anything that crosses the internet.
If the Minecraft server is on the same machine as the service, its connector can use
`http://127.0.0.1:8080` directly, and the proxy only serves visitors.

With [Caddy](https://caddyserver.com), which gets a certificate by itself, that's all it needs:

```
map.example.com {
	reverse_proxy 127.0.0.1:8080
}
```

With nginx, let through the asset pack, which the connector sends in one request:

```nginx
server {
    listen 443 ssl;
    server_name map.example.com;
    # ssl_certificate and ssl_certificate_key, e.g. from Certbot

    # The asset pack can be up to 128 MB
    client_max_body_size 128m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }
}
```

Pages keep a stream open to hear about changes, which needs nothing more from nginx. The service
tells nginx not to buffer it, and sends something every 30 seconds, within nginx's usual 60 second
timeout. Keep any other proxy's timeout above 30 seconds too.

## Setting up the connector

1. Put the connector's jar in the Minecraft server's `mods` folder, along with Fabric API.
2. Make `config/scry/config.yml` in the server's folder, with the service's address, and the
   world's ID and key from the service's config:

   ```yaml
   service:
     address: "https://map.example.com"
     world: "my-world"
     key: "change-this-to-a-long-secret"

   asset_pack:
     accept_minecraft_eula: true
   ```

   The connector writes its defaults to `config/scry/config.dist.yml` each time the server starts,
   with what every setting does, e.g. which maps there are, and what's sent about players.
   Anything in `config.yml` is used over them.

3. Start the server.

Setting `accept_minecraft_eula` to true says you accept the
[Minecraft EULA](https://aka.ms/MinecraftEULA). The connector then downloads the game from Mojang
(about 110 MB) and makes an asset pack from it, with any resource packs in its config, which takes
a few minutes the first time. It's kept in the server's `scry` folder, and only made again when the
game, the connector, or the resource packs change. The maps can't be drawn until there's one.

## The first import

Once the server's started, the connector imports every map: it sends each explored chunk to the
service, and tells the service which maps there are. The maps fill in as it goes, so they can be
looked at straight away. Its progress is logged, e.g. `Importing overworld: 120 of 948 regions
done, and 98304 chunks sent`.

An import sends 100 chunks a second at most, and less when the server's struggling to keep up, so
it barely affects players. A big world can still take a few hours. Change `chunks_per_second` in
`import` to make it slower or faster. If the server stops, the import carries on from where it got
to the next time it starts.

After that, the connector only sends what changes, every few seconds, along with the server's
status every second.

## What visitors see

Visitors see the maps in the connector's config, along with what's live on the server, in layers
that they can switch on and off:

- **Players**, where they are, with their health and armour. The service downloads their skins
  from Mojang, to show their faces. Spectators and invisible players aren't shown, and ops can hide
  others with [commands](#commands).
- **Named banners**, i.e. banners that players have named in an anvil, where they can be seen.
- **Other mods' areas**, e.g. Resource Zones' zones, drawn as boxes, with the names and
  descriptions that the mods give them.

Each can be turned off in the connector's config, so it's not sent at all, or in a world's settings
in the service's config, so it's kept but not shown:

| What | Connector | Service |
| --- | --- | --- |
| Players | `players.show` | `show_players` |
| Players' health and armour | `players.show_stats` | `show_player_stats` |
| Named banners | `banners.show` | `show_banners` |
| Other mods' layers | `layers.hidden`, by their IDs | `show_layers` |

A world's `layers` in the service's config can also give mods' layers names and colours of your
own, by their IDs.

## Commands

Ops of level 3 or more can use these:

| Command | What it does |
| --- | --- |
| `/scry import` | Imports every map again |
| `/scry import <map>` | Imports one map again, e.g. `/scry import nether` |
| `/scry players hide <player>` | Hides a player on the maps |
| `/scry players hide <player> completely` | Stops sending a player at all |
| `/scry players show <player>` | Shows a hidden player again |
| `/scry players hidden` | Lists the hidden players |

## More than one world

One service can show several worlds, e.g. a server's seasons, or a creative server next to a
survival one. Add each to the service's `worlds`, with a key of its own, then set its connector up
the same way. The first world in the list is the one visitors see to begin with.

A world that's no longer played can be `archived` in the service's config. Its maps stay, but its
connector is refused.

## Backups

The storage folder has everything the service keeps, so back it up if you have archived worlds.
Other worlds' maps can always be made again from their saves with `/scry import`, but an archived
world's are only in the storage folder, unless its save is run on a server again.

The connector keeps its own files in the world's `scry` folder, e.g. who's hidden, and how far
imports have got. They're backed up with the world.

## Updating

Update the service first, then the connectors. `scryd -version` says which version you have, and
`scryd -formats` prints the connector format versions it accepts as JSON. A service reads what older
connectors send, but when the server starts, a connector checks that the service reads what it
sends. If it doesn't, the connector logs which formats the service needs updating for, and sends
nothing until a restart.

Before updating, read the Upgrading section of each release's notes since yours, in
[`CHANGELOG.md`](../CHANGELOG.md), or on the
[releases page](https://github.com/seeruk/scry/releases).
