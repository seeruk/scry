# Map prototype

What I used to find out if the map would work, before building any of it. It's only here to learn
from: it's quick, untidy, and only tried with Minecraft 26.4, so nothing should be built on top of
it. What it showed is in the ADRs, mostly 0003, 0009, and 0014.

- `exporter/` loads the game's models without its window (`Export`), turns a region into visible
  blocks for the page (`Measure`), and has the programs I used to compare sizes and rules.
- `page/` draws a region with WebGL. The parts worth another look are the camera tipping over as you
  zoom out (`tipped` and `view`), and finding when to switch to the images (`tuner.js`).

## Running the page

```bash
python3 -m http.server 8798 --directory lab/prototype-map/page
```

It needs data that's made from the game's files, which isn't in git. To make it again, you need Java
25, the game's merged jar and libraries (Loom caches both), and a folder with the game's `assets`:

```bash
javac -cp "$CLASSPATH" -d out exporter/*.java
java -cp "out:$CLASSPATH" Measure <folder with assets> <folder of regions> page "-2,-2"
```

`node page/tuner-test.js` tries the switching on made-up fast and slow devices.
