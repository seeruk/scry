import type { Texture } from './asset-pack';
import { readImage, type Zip } from './zip';

// LAYER_SIZE is how wide and high each of an atlas's layers is, in pixels
export const LAYER_SIZE = 1024;

// SMALLEST_CELL is the narrowest that a cell can be. The atlas can be shrunk until these are a
// single pixel, without any texture running into the ones around it.
export const SMALLEST_CELL = 16;

// maxLayers keeps the atlas to 64 MB, as some resource packs' textures are huge
const maxLayers = 16;
const slotsAcross = LAYER_SIZE / SMALLEST_CELL;

// Cell is the square of an atlas that a texture's stretched to fill
export interface Cell {
  layer: number;
  x: number;
  y: number;
  size: number;
}

export interface Atlas {
  cells: Cell[];
  layers: number;
}

// MISSING_TEXTURE is the size of the texture that's drawn for blocks the asset pack doesn't have
export const MISSING_TEXTURE = { width: 16, height: 16 };

// layOutAtlas gives each texture a cell. It's the next power of two up from the texture's own size,
// unless there's too much to fit, when the biggest textures are shrunk.
export function layOutAtlas(textures: Pick<Texture, 'width' | 'height'>[]): Atlas {
  let largest = LAYER_SIZE;
  let sizes = cellSizes(textures, largest);
  while (slotsFor(sizes) > maxLayers * slotsAcross ** 2 && largest > SMALLEST_CELL) {
    largest /= 2;
    sizes = cellSizes(textures, largest);
  }

  // From the biggest down, each starts at a multiple of its own size, so it's always a whole square
  const cells: Cell[] = new Array(textures.length);
  const biggestFirst = sizes.map((_, texture) => texture).sort((a, b) => sizes[b]! - sizes[a]!);
  let slot = 0;
  for (const texture of biggestFirst) {
    cells[texture] = cellAt(slot, sizes[texture]!);
    slot += slotsIn(sizes[texture]!);
  }
  return { cells, layers: Math.ceil(slot / slotsAcross ** 2) };
}

function cellSizes(textures: Pick<Texture, 'width' | 'height'>[], largest: number): number[] {
  return textures.map(({ width, height }) => {
    const size = 2 ** Math.ceil(Math.log2(Math.max(width, height, SMALLEST_CELL)));
    return Math.min(size, largest);
  });
}

function slotsFor(sizes: number[]): number {
  return sizes.reduce((slots, size) => slots + slotsIn(size), 0);
}

function slotsIn(size: number): number {
  return (size / SMALLEST_CELL) ** 2;
}

// Slots go along a Z-order curve, so any that are next to each other make up squares
function cellAt(slot: number, size: number): Cell {
  let x = 0, y = 0;
  for (let bit = 0; 1 << bit < slotsAcross; bit++) {
    x |= (slot >> 2 * bit & 1) << bit;
    y |= (slot >> 2 * bit + 1 & 1) << bit;
  }
  return { layer: Math.floor(slot / slotsAcross ** 2), x: x * SMALLEST_CELL, y: y * SMALLEST_CELL, size };
}

// drawAtlas draws every texture in its cell, with the first frame of any that are animated, and the
// missing texture in any cells after theirs. It gives each layer's pixels in turn, with their
// colours already multiplied by their alpha, so that shrinking the atlas doesn't mix in the colours
// of pixels that can't be seen.
export async function drawAtlas(atlas: Atlas, textures: Texture[], pack: Zip): Promise<Uint8Array> {
  const contexts = Array.from({ length: atlas.layers }, () =>
    new OffscreenCanvas(LAYER_SIZE, LAYER_SIZE).getContext('2d', { willReadFrequently: true })!);
  for (const cell of atlas.cells.slice(textures.length)) drawMissing(contexts[cell.layer]!, cell);

  await Promise.all(textures.map(async (texture, i) => {
    const image = await readImage(pack, texture.image);
    const { layer, x, y, size } = atlas.cells[i]!;
    const context = contexts[layer]!;
    const frame = texture.animation?.frames[0]?.index ?? 0;
    const across = Math.floor(image.width / texture.width);
    context.imageSmoothingEnabled = size < texture.width;
    context.drawImage(image, frame % across * texture.width, Math.floor(frame / across) * texture.height,
      texture.width, texture.height, x, y, size, size);
    image.close();
  }));

  const layerBytes = LAYER_SIZE ** 2 * 4;
  const pixels = new Uint8Array(atlas.layers * layerBytes);
  contexts.forEach((context, layer) => {
    pixels.set(context.getImageData(0, 0, LAYER_SIZE, LAYER_SIZE).data, layer * layerBytes);
  });
  multiplyByAlpha(pixels);
  return pixels;
}

function multiplyByAlpha(pixels: Uint8Array) {
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3]! / 255;
    pixels[i] = Math.round(pixels[i]! * alpha);
    pixels[i + 1] = Math.round(pixels[i + 1]! * alpha);
    pixels[i + 2] = Math.round(pixels[i + 2]! * alpha);
  }
}

// Draws purple and black squares in the cell, as the game does for textures it can't find
function drawMissing(context: OffscreenCanvasRenderingContext2D, { x, y, size }: Cell) {
  const half = size / 2;
  context.fillStyle = '#000';
  context.fillRect(x, y, size, size);
  context.fillStyle = '#f800f8';
  context.fillRect(x + half, y, half, half);
  context.fillRect(x, y + half, half, half);
}
