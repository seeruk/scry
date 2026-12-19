import type { Area, ModLayer, Rectangle } from './mod-layers';

// PALETTE has the colours that layers are drawn in when their mods don't pick one, by their place
// in the world's layers, as `#rrggbb`. They stand out from grass, sand, stone, and water.
const PALETTE = ['#e8801a', '#4fa3e0', '#d65db1', '#f2c84b', '#e05252', '#4fd1c5', '#9b7be0', '#c6e04f'];

// MOST_AREAS is the most areas that can be drawn on a map at once, as a grid has a 16-bit number
// for each cell, and 0 is none
export const MOST_AREAS = 2 ** 16 - 1;

// PlacedArea is an area on the shown map, with the colour it's drawn in, as `#rrggbb`
export interface PlacedArea {
  area: Area;
  colour: string;
}

// layerColour gives the colour that a layer's drawn in, which is its own, or else the palette's at
// its place in the world's layers
export function layerColour(layer: ModLayer, place: number): string {
  return layer.colour ?? PALETTE[place % PALETTE.length]!;
}

// rgbOf gives the red, green, and blue of a colour, as `#rrggbb`, from 0 to 255 each
export function rgbOf(colour: string): [red: number, green: number, blue: number] {
  return [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16)) as [number, number, number];
}

// placeAreas gives the areas in a dimension, from the layers that are shown, in the order they're
// drawn in, so later ones go over earlier ones, as they do in the world's list. Any past
// `MOST_AREAS` are left out.
export function placeAreas(
  layers: ModLayer[], dimension: string, isShown: (layer: ModLayer) => boolean,
): PlacedArea[] {
  const placed: PlacedArea[] = [];
  layers.forEach((layer, place) => {
    if (!isShown(layer)) return;
    const colour = layerColour(layer, place);
    for (const area of layer.areas) {
      if (area.dimension === dimension) placed.push({ area, colour });
    }
  });
  return placed.slice(0, MOST_AREAS);
}

// areaAt gives the area that's drawn at a block, which is the last one it's in, if there is one
export function areaAt(areas: PlacedArea[], x: number, z: number): PlacedArea | undefined {
  return areas.findLast(({ area }) => area.rectangles.some(([west, north, east, south]) =>
    x >= west && x <= east && z >= north && z <= south));
}

// AreaGrid is the part of a map that a grid covers, which is `size` cells each way. Its
// north-western cell starts at the block at `west`, `north`, and each cell is `scale` blocks wide.
export interface AreaGrid {
  west: number;
  north: number;
  size: number;
  scale: number;
}

// areaGrid gives the area that's drawn in each cell of a grid, by rows from the north, as its index
// in `areas` plus 1, or 0 if there's none. The edges of each rectangle are rounded to the nearest
// edges of cells, so a cell's in an area if about half of it is.
export function areaGrid(areas: PlacedArea[], { west, north, size, scale }: AreaGrid): Uint16Array {
  const grid = new Uint16Array(size * size);
  areas.forEach(({ area }, index) => {
    for (const rectangle of area.rectangles) fillRectangle(grid, rectangle, index + 1, { west, north, size, scale });
  });
  return grid;
}

// Fills the cells of a grid that a rectangle covers with a number
function fillRectangle(grid: Uint16Array, [west, north, east, south]: Rectangle, number: number, at: AreaGrid) {
  const [fromX, toX] = cellsCovered(west, east, at.west, at.scale);
  const [fromZ, toZ] = cellsCovered(north, south, at.north, at.scale);
  const left = Math.max(0, fromX), right = Math.min(at.size, toX);
  if (left >= right) return;
  for (let z = Math.max(0, fromZ); z < Math.min(at.size, toZ); z++) {
    grid.fill(number, z * at.size + left, z * at.size + right);
  }
}

// cellsCovered gives the cells along a row or column of a grid that blocks `from` to `to` cover,
// from the first to just past the last, counting from the cell that starts at block `start`. The
// ends are rounded to the nearest edges of cells, but they always cover the cell that their middle
// is in, so a small area doesn't go missing.
export function cellsCovered(from: number, to: number, start: number, scale: number): [number, number] {
  const first = (from - start) / scale, end = (to + 1 - start) / scale;
  const roundedFirst = Math.round(first), roundedEnd = Math.round(end);
  if (roundedEnd > roundedFirst) return [roundedFirst, roundedEnd];
  const middle = Math.floor((first + end) / 2);
  return [middle, middle + 1];
}
