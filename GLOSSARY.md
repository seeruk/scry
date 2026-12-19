# Scry

Live web maps of a Minecraft server, drawn to look like the game.

## Language

### Who and what

**Server**:
A Minecraft server, which runs a **World** and sends it to the **Service** with a **Connector**. It
never means the **Service**.
_Avoid_: Game server, backend (for the server)

**World**:
One of the game's saves, e.g. a season of a server, shown as a group of **Maps**, with the asset
pack it's drawn with. It's still shown once no **Server** runs it.
_Avoid_: Save, season, server (for a world)

**Archived world**:
A **World** that its **Owner** has set as no longer played, so nothing that needs a **Server** to be
running is shown for it, e.g. the time on the server.
_Avoid_: Offline world, historic world, finished world

**Connector**:
The mod or plugin that runs on the **Server**, and sends the **Service** what's on the **Maps**.
_Avoid_: Mod, plugin, agent

**Service**:
The program that keeps what the **Connector** sends it, and serves the **Maps** to **Visitors**.
_Avoid_: Server, backend, map server

**Player**:
Someone playing on a **Server**, who can be seen on its **Maps** unless they're hidden.
_Avoid_: User, visitor (for a player)

**Status**:
What's live on a **Server**: whether it's running, the time on its clocks, and the **Players** who
can be shown. A **World** whose **Server** hasn't sent one for a while is offline.
_Avoid_: Heartbeat, presence

**Owner**:
Whoever runs a **Service**, and the **Servers** that send to it.
_Avoid_: Admin, user, customer

**Visitor**:
Someone looking at a **Map** in their browser, whether or not they play on the **Server**.
_Avoid_: User, viewer, player (for a visitor)

### Maps

**Map**:
One of a **World**'s dimensions, as shown to **Visitors**. A dimension can have several, each a
**Surface map** or a **Cave map**.
_Avoid_: World, dimension (for a map)

**Surface map**:
A **Map** of what daylight reaches or can be seen from the sky, so caves and sealed rooms aren't
on it.
_Avoid_: Overworld map

**Cave map**:
A **Map** of everything that touches air or a fluid, however deep it is.
_Avoid_: Nether map, underground map

**Import**:
Sending the **Service** every chunk that's been explored, for a new **Map**, or to rebuild one.
_Avoid_: Full render, sync

**Change**:
A difference in a **Map** from blocks that changed while the **Server** ran, or from chunks that are
newly explored. The **Connector** sends the chunks a few seconds later, not as part of an
**Import**, and the **Service** tells pages which tiles and reliefs are different.
_Avoid_: Update, live render, delta

**Tile**:
A square of 8 by 8 chunks of a **Map**, which is stored, sent, and updated as a whole.
_Avoid_: Region (which is a Minecraft file, of 32 by 32 chunks), image

**Relief**:
A flat picture of a square of a **Map** from straight above, for when it's zoomed out. It has a
colour and a height for each block, or group of blocks.
_Avoid_: Image, overview, low-res

**Visible block**:
A block that's shown on a **Map**. Every other block is a **Hidden block**.
_Avoid_: Surface block, exposed block

**Hidden block**:
A block that's left out of a **Map** to keep it secret, e.g. a buried ore.
_Avoid_: Cave block, underground block

**Darkness**:
A hidden space on a **Surface map** that faces one that can be seen into, e.g. where what can be
seen of a cave ends, or behind tinted glass. It's drawn black, whatever's really there.
_Avoid_: Void, shadow

### What's on a map

**Marker**:
A point on a **Map** with a name, e.g. where a **Player** is, or a named banner.
_Avoid_: Pin, icon, waypoint

**Area**:
A part of a **Map** with a name, an outline, and sometimes a description, e.g. a claim, or one of
Resource Zones' zones.
_Avoid_: Zone, claim, region (which is a Minecraft file)

**Layer**:
A named group of **Markers** and **Areas** that a **Visitor** can show or hide together.
_Avoid_: Overlay, category

### Looks

**Asset pack**:
Everything a **Map** is drawn with, made from one version of the game: its blocks' models, textures,
and colours.
_Avoid_: Model pack, pack (alone), resource pack (for an asset pack)

**Asset exporter**:
The tool that makes an **Asset pack** from the game.
_Avoid_: Exporter (alone), generator

**Resource pack**:
Minecraft's own kind of pack, which changes how the game looks.
_Avoid_: Texture pack, pack (alone)
