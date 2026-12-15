// Hillshading lightens or darkens the ground by how much it slopes towards or away from the sun,
// which is the same for tiles and reliefs, so one fades into the other

// SUN is the direction that the sun's light comes from, which is the north-west, at a slope
export const SUN = normalize([-1, 2, -1]);

// CONTRAST is how much lighter or darker slopes are than if the sun's light was all there was
export const CONTRAST = 0.6;

// DARKEST and LIGHTEST are the most that slopes are darkened or lightened
export const DARKEST = 0.6;
export const LIGHTEST = 1.25;

// NOTHING is the height of a column with nothing in it
export const NOTHING = Number.NaN;

// hillshade gives how much lighter or darker the top of each column is, from the heights of a
// square of columns `width` wide, from north to south, then from west to east. At its edges, each
// slope only comes from the columns inside, and a column with nothing in it is taken to be as high
// as the one next to it.
export function hillshade(heights: Float64Array, width: number): Float32Array {
  const shades = new Float32Array(heights.length).fill(1);
  for (let z = 0; z < width; z++) {
    for (let x = 0; x < width; x++) {
      const own = heights[z * width + x]!;
      if (Number.isNaN(own)) continue;
      const near = (nearX: number, nearZ: number) => {
        const height = heights[nearZ * width + nearX]!;
        return Number.isNaN(height) ? own : height;
      };
      const west = Math.max(x - 1, 0), east = Math.min(x + 1, width - 1);
      const north = Math.max(z - 1, 0), south = Math.min(z + 1, width - 1);
      const eastward = (near(east, z) - near(west, z)) / (east - west);
      const southward = (near(x, south) - near(x, north)) / (south - north);
      shades[z * width + x] = shadeOf(eastward, southward);
    }
  }
  return shades;
}

// shadeOf gives how much lighter or darker ground is that goes up by `eastward` for each block
// east, and `southward` for each block south. Level ground keeps its colour.
function shadeOf(eastward: number, southward: number): number {
  const normal = normalize([-eastward, 1, -southward]);
  const lit = (normal[0] * SUN[0] + normal[1] * SUN[1] + normal[2] * SUN[2]) / SUN[1];
  return Math.min(LIGHTEST, Math.max(DARKEST, 1 + (lit - 1) * CONTRAST));
}

function normalize([x, y, z]: readonly [number, number, number]): readonly [number, number, number] {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}
