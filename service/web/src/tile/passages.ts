import { INSIDE } from '../looks/faces';
import type { Message } from './message';
import { sectionOf, TILE_CHUNKS, TILE_WIDTH, type TilePos } from './mesh';

// What's known of each space in a tile while its passages are found
const VISIBLE = 1;
const FACED = 2;
const OPEN = 4;

// Spaces are numbered ((y - minY) * TILE_WIDTH + z) * TILE_WIDTH + x in the tile, so X takes up
// this many bits of it, and each layer of spaces this many
const X_BITS = Math.log2(TILE_WIDTH);
const LAYER_SPACES = TILE_WIDTH * TILE_WIDTH;

// Cells are a section's spaces, numbered (y * 16 + z) * 16 + x within it
const SECTION_CELLS = 16 * 16 * 16;

// findPassages finds which sides of each of a tile's sections open spaces join, as the game does
// for cave culling. It gives 6 bytes for each section, in the order `sectionOf` numbers them, then
// in the order of SIDES. Each has a bit for each side, in the same order, that open spaces join to
// that side, including its own bit if any open space touches it.
//
// A visible block's space is open if a visible side faces it. Every other space is open if open
// spaces that visible sides face join it, without going through visible blocks, which leaves out
// hidden blocks, as no visible side faces them. Chunks that haven't been explored are open, and so
// is the sky above each column's highest block.
//
// Only a chunk's own blocks decide which of its spaces are open, so visible sides only open spaces
// in their own chunk, and open spaces only join others in theirs. Chunks are sent when they change,
// so the blocks either side of a chunk's sides can be from different times, and not agree.
export function findPassages(message: Message, pos: TilePos, layers: number): Uint8Array {
  const spaces = new Uint8Array(LAYER_SPACES * layers * 16);
  openUnexplored(spaces, message, pos);
  const faced = markBlocks(spaces, message, pos);
  openSky(spaces);
  openFromFaced(spaces, faced);
  const passages = new Uint8Array(layers * TILE_CHUNKS * TILE_CHUNKS * 6);
  for (let layer = 0; layer < layers; layer++) {
    for (let z = 0; z < TILE_CHUNKS; z++) {
      for (let x = 0; x < TILE_CHUNKS; x++) findSectionPassages(spaces, passages, x, layer, z);
    }
  }
  return passages;
}

function openUnexplored(spaces: Uint8Array, message: Message, pos: TilePos) {
  const explored = new Set(message.chunks.map(({ x, z }) => `${x - pos.x * TILE_CHUNKS},${z - pos.z * TILE_CHUNKS}`));
  const height = spaces.length / LAYER_SPACES;
  for (let chunkZ = 0; chunkZ < TILE_CHUNKS; chunkZ++) {
    for (let chunkX = 0; chunkX < TILE_CHUNKS; chunkX++) {
      if (explored.has(`${chunkX},${chunkZ}`)) continue;
      for (let y = 0; y < height; y++) {
        for (let z = chunkZ * 16; z < chunkZ * 16 + 16; z++) {
          const start = (y * TILE_WIDTH + z) * TILE_WIDTH + chunkX * 16;
          spaces.fill(OPEN, start, start + 16);
        }
      }
    }
  }
}

// Marks visible blocks' spaces, and the spaces their visible sides face, and gives the faced ones
function markBlocks(spaces: Uint8Array, message: Message, pos: TilePos): SpaceStack {
  const placed = message.chunks.map(({ x, z, positions }) =>
    spacesOf(positions, x - pos.x * TILE_CHUNKS, z - pos.z * TILE_CHUNKS));
  for (const blocks of placed) {
    for (let block = 0; block < blocks.length; block++) spaces[blocks[block]!]! |= VISIBLE;
  }
  const faced = new SpaceStack();
  message.chunks.forEach((chunk, i) => {
    const blocks = placed[i]!;
    for (let block = 0; block < blocks.length; block++) {
      const space = blocks[block]!, sides = chunk.sides[block]!;
      if (sides >> INSIDE & 1) {
        spaces[space]! |= FACED;
        faced.push(space);
      }
      for (let side = 0; side < 6; side++) {
        if (!(sides >> side & 1)) continue;
        const next = nextInChunk(spaces, space, side);
        if (next < 0) continue;
        spaces[next]! |= FACED;
        faced.push(next);
      }
    }
  });
  return faced;
}

// Gives the space in the tile of each of a chunk's blocks, from its X and Z in the tile, in chunks
function spacesOf(positions: Uint32Array, chunkX: number, chunkZ: number): Uint32Array {
  const spaces = new Uint32Array(positions.length);
  for (let i = 0; i < positions.length; i++) {
    // A position is ((y - minY) * 16 + z) * 16 + x, in the chunk
    const position = positions[i]!;
    spaces[i] = ((position >> 8) * TILE_WIDTH + chunkZ * 16 + (position >> 4 & 15)) * TILE_WIDTH
      + chunkX * 16 + (position & 15);
  }
  return spaces;
}

// Opens the spaces above each column's highest visible block. Any block there would be the
// highest, and the highest is always visible, so they're the sky.
function openSky(spaces: Uint8Array) {
  const sky = new Uint8Array(LAYER_SPACES).fill(1);
  for (let layer = spaces.length - LAYER_SPACES; layer >= 0; layer -= LAYER_SPACES) {
    for (let column = 0; column < LAYER_SPACES; column++) {
      if (!sky[column]) continue;
      if (spaces[layer + column]! & VISIBLE) sky[column] = 0;
      else spaces[layer + column]! |= OPEN;
    }
  }
}

// Opens every space that isn't a visible block's, and that the spaces visible sides face join
function openFromFaced(spaces: Uint8Array, faced: SpaceStack) {
  const opened = new SpaceStack();
  while (faced.length > 0) openIfClosed(spaces, opened, faced.pop());
  while (opened.length > 0) {
    const space = opened.pop();
    for (let side = 0; side < 6; side++) {
      const next = nextInChunk(spaces, space, side);
      if (next >= 0) openIfClosed(spaces, opened, next);
    }
  }
}

function openIfClosed(spaces: Uint8Array, opened: SpaceStack, space: number) {
  if (spaces[space]! & (VISIBLE | OPEN)) return;
  spaces[space]! |= OPEN;
  opened.push(space);
}

// Finds which sides of a section each group of open spaces that join touches, and joins them.
// Sections that are all open or all closed are worked out without looking for groups.
function findSectionPassages(spaces: Uint8Array, passages: Uint8Array, chunkX: number, layer: number, chunkZ: number) {
  const first = (layer * 16 * TILE_WIDTH + chunkZ * 16) * TILE_WIDTH + chunkX * 16;
  const open = new Uint8Array(SECTION_CELLS);
  let opened = 0;
  for (let row = 0; row < 16 * 16; row++) {
    const start = first + ((row >> 4) * TILE_WIDTH + (row & 15)) * TILE_WIDTH;
    for (let x = 0; x < 16; x++) {
      const known = spaces[start + x]!;
      if (known & VISIBLE ? known & FACED : known & OPEN) {
        open[row * 16 + x] = 1;
        opened++;
      }
    }
  }
  const at = sectionOf(chunkX, layer, chunkZ) * 6;
  if (opened === 0) return;
  if (opened === SECTION_CELLS) {
    passages.fill(0b111111, at, at + 6);
    return;
  }

  const stack = new Int32Array(SECTION_CELLS);
  for (let start = 0; start < SECTION_CELLS; start++) {
    if (!open[start]) continue;
    open[start] = 0;
    stack[0] = start;
    let height = 1, touched = 0;
    while (height > 0) {
      const cell = stack[--height]!;
      for (let side = 0; side < 6; side++) {
        const next = nextCell(cell, side);
        if (next < 0) {
          touched |= 1 << side;
        } else if (open[next]) {
          open[next] = 0;
          stack[height++] = next;
        }
      }
    }
    for (let side = 0; side < 6; side++) {
      if (touched >> side & 1) passages[at + side]! |= touched;
    }
  }
}

// Gives the cell next to one along a side, in the order of SIDES, or -1 if that's past the
// section's side
function nextCell(cell: number, side: number): number {
  switch (side) {
    case 0: return cell >> 8 === 0 ? -1 : cell - 256;
    case 1: return cell >> 8 === 15 ? -1 : cell + 256;
    case 2: return (cell >> 4 & 15) === 0 ? -1 : cell - 16;
    case 3: return (cell >> 4 & 15) === 15 ? -1 : cell + 16;
    case 4: return (cell & 15) === 0 ? -1 : cell - 1;
    default: return (cell & 15) === 15 ? -1 : cell + 1;
  }
}

// Gives the space next to one along a side, in the order of SIDES, or -1 if that's past its
// chunk's sides, or the tile's top or bottom
function nextInChunk(spaces: Uint8Array, space: number, side: number): number {
  switch (side) {
    case 0: return space < LAYER_SPACES ? -1 : space - LAYER_SPACES;
    case 1: return space + LAYER_SPACES >= spaces.length ? -1 : space + LAYER_SPACES;
    case 2: return (space >> X_BITS & 15) === 0 ? -1 : space - TILE_WIDTH;
    case 3: return (space >> X_BITS & 15) === 15 ? -1 : space + TILE_WIDTH;
    case 4: return (space & 15) === 0 ? -1 : space - 1;
    default: return (space & 15) === 15 ? -1 : space + 1;
  }
}
// SpaceStack is a stack of spaces, which grows as it needs to
class SpaceStack {
  private spaces = new Int32Array(65536);
  length = 0;

  push(space: number) {
    if (this.length === this.spaces.length) {
      const spaces = new Int32Array(this.spaces.length * 2);
      spaces.set(this.spaces);
      this.spaces = spaces;
    }
    this.spaces[this.length++] = space;
  }

  pop(): number {
    return this.spaces[--this.length]!;
  }
}
