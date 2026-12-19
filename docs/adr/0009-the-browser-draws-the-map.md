# The browser draws the map

The service sends visible blocks, and the browser turns them into models and draws them, with WebGL.
Top-down and isometric are different cameras on the same blocks, as a 3D view would be, and the
time of day is only a setting, so the service stores one small copy of the world that does for all
of them.

Zoomed out, there'd be too much to draw, so the browser switches to reliefs from the service, which
are small images with a colour and a height for each block, or group of blocks. Each level is half
the size of the last, so the whole world can fit on the screen without being any slower.

The reliefs are only drawn flat, from straight above. As a visitor zooms out of the isometric view,
the camera tips over smoothly until it's looking straight down, and only then does the map switch
to the reliefs, so the two line up and there's no jump. A 3D view's perspective would flatten on the
way too. The blocks fade into the reliefs' look on the way: their textures fade into their
average colours, and the darker corners where blocks meet, as in the game, fade into hillshading.
Hillshading is weaker the more light from blocks there is, so what glows, and what it lights, isn't
shaded. Shadows only come from the daylight that reaches each block, and maps with no day (e.g. the
Nether) are in full daylight everywhere, as nothing casts a shadow there in the game. Zooming back
in tips the camera back to where it was.

How far out that happens depends on the visitor's device, so the page works it out for itself. It
watches how often frames are late while the visitor zooms around that point, then switches to the
reliefs sooner if too many are, or later if there's room. While it watches, the map's drawn on every
frame until the visitor stops moving it, so it's timing the device, not how often they move it. It
aims for 60 frames a second, or as many as the screen shows if that's fewer (e.g. a phone saving its
battery), and remembers the answer in the browser. Visitors can aim for 30 instead, which also
limits the map to 30, to save battery or keep blocks for longer. Or they can aim for as many as the
screen shows (e.g. 120), which is smoother, but blocks are drawn less far out. They can also pick
where it switches by hand.

Anything that makes the map look better but slower to draw (e.g. anti-aliasing) is a setting as
well, so visitors can turn it down if their device is struggling.

The map itself is drawn by plain TypeScript, with no framework. The controls around it (e.g. the
player list, and the switches for layers) are in React, and tell the map what to show.

I tried this with real regions, on an M3 Max. A region of 1.2 million block faces was a 0.5 MB
download, ready to draw in under a tenth of a second. At 2560 × 1440, a frame took 9 ms with blocks
about 4 pixels wide, but 76 ms at 1 pixel, which is why zooming out needs the reliefs.

On an iPhone 16 Pro Max, the same region was ready in 0.4 seconds. These are its times for a frame
of the isometric view, at twice the CSS resolution, skipping chunks that are off the screen:

| Block width in CSS pixels | Drawn from | Frame |
| --- | --- | --- |
| 16 | Blocks | 4 ms |
| 6 | Blocks | 9 ms |
| 4 | Blocks | 15 ms |
| 2.5 | Blocks | 15 to 18 ms |
| 2 or less | Images | 1 to 2 ms |

| Stored for a full region | Size |
| --- | --- |
| Visible blocks | 0.7 to 1.3 MB |
| Reliefs, every level | 0.1 to 0.3 MB |
| 3D models, ready to draw | 22 to 25 MB |
| Isometric images, from one angle in daylight | 38 to 49 MB |

## Consequences

- The page relies on the visitor's graphics chip. I've tried it on a fast phone, and an old iPad
  (6th generation), which draws blocks close in at about 30 frames a second, and the flat map at
  60. Slower devices switch to the reliefs sooner, and draw at half resolution.
- There's no isometric or 3D view of a large area, only the flat one.

## Considered Options

- **Images for everything**, as Dynmap and squaremap do: the lightest for visitors, but every angle
  and time of day needs its own set, and they're redrawn whenever something changes.
- **Reliefs drawn at an angle**, as a landscape made from their heights: the view wouldn't have to
  tip over, but it's more to draw, for hills that are tiny by then.
- **3D models made by the service**, as BlueMap does up close: the browser has less to do, but
  there's over 30 times as much to store and send.
- **A speed test when the page loads**, to pick when to switch to the reliefs: it'd be right from
  the start, but the phone took anywhere from 5 to 15 ms to draw about the same number of faces, as
  if it only worked as hard as it had to, so a short test says little about what it can do.
