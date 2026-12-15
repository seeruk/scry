// RELIEF_WIDTH is how many pixels wide and long a relief is. At level 0, it's a tile, with a pixel
// for each block, and each level above has a pixel for twice as many blocks each way.
export const RELIEF_WIDTH = 128;

// MAX_LEVEL is the highest level that the service makes reliefs at
export const MAX_LEVEL = 12;

const VERSION = 2;

// The planes that a relief is written in, each with a byte for every pixel
const PLANES = 7;
const [RED, GREEN, BLUE, PRESENCE, LIGHT, HEIGHT_LOW, HEIGHT_HIGH] = [0, 1, 2, 3, 4, 5, 6] as const;

// ReliefPos is where a relief is on a map, in reliefs at its level
export interface ReliefPos {
  level: number;
  x: number;
  z: number;
}

// reliefAbove gives the position of the relief at the next level up that a relief is a quarter of
export function reliefAbove({ level, x, z }: ReliefPos): ReliefPos {
  return { level: level + 1, x: Math.floor(x / 2), z: Math.floor(z / 2) };
}

// reliefsBelow gives the positions of the four reliefs at the next level down that a relief is made
// from
export function reliefsBelow({ level, x, z }: ReliefPos): ReliefPos[] {
  return [0, 1].flatMap(dx => [0, 1].map(dz => ({ level: level - 1, x: x * 2 + dx, z: z * 2 + dz })));
}

// Relief is a square of a map from straight above, as docs/relief-format.md describes. Its pixels
// go from north to south, then from west to east.
export interface Relief {
  // colours has each pixel's red, green, blue, then 255 if there's anything there, or 0 if not
  colours: Uint8Array;
  // heights has how high the top of each pixel is, in blocks
  heights: Int16Array;
  // light has the light from other blocks on each pixel, from 0 to 15
  light: Uint8Array;
}

// readRelief reads a relief once it's unzipped. It throws if it's in another version, or damaged.
export function readRelief(bytes: Uint8Array): Relief {
  const pixels = RELIEF_WIDTH * RELIEF_WIDTH;
  if (bytes[0] !== VERSION) throw new Error(`the relief is in version ${bytes[0]} of its format`);
  if (bytes.length !== 1 + PLANES * pixels) throw new Error(`the relief is ${bytes.length} bytes`);

  const plane = (i: number) => bytes.subarray(1 + i * pixels, 1 + (i + 1) * pixels);
  const colours = new Uint8Array(pixels * 4);
  for (const [i, channel] of [RED, GREEN, BLUE, PRESENCE].entries()) readBytes(plane(channel), colours, i, 4);
  const light = new Uint8Array(pixels);
  readBytes(plane(LIGHT), light, 0, 1);

  const heights = new Int16Array(pixels);
  const low = plane(HEIGHT_LOW), high = plane(HEIGHT_HIGH);
  for (let at = 0; at < pixels; at++) {
    const step = low[at]! | high[at]! << 8;
    heights[at] = at % RELIEF_WIDTH === 0 ? step : heights[at - 1]! + step;
  }
  return { colours, heights, light };
}

// Reads a plane of bytes into every `step`th byte of `into`, from `first`. Each byte is written as
// how much it's gone up from the one to its west.
function readBytes(plane: Uint8Array, into: Uint8Array, first: number, step: number) {
  let last = 0;
  for (let at = 0; at < plane.length; at++) {
    last = at % RELIEF_WIDTH === 0 ? plane[at]! : last + plane[at]! & 255;
    into[at * step + first] = last;
  }
}
