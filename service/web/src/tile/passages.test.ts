import { expect, test } from 'vitest';
import { SIDES } from '../looks/asset-pack';
import { type Chunk, ChunkLight, type Message } from './message';
import { sectionOf } from './mesh';
import { findPassages } from './passages';

// Messages here are in the tile at 0, 0, with `minY` at 0. Blocks are given as X, Y, Z in their
// chunk, and the sides of theirs that are visible.

const ALL = 0b111111;
const bit = (side: string) => 1 << SIDES.indexOf(side as never);
const DOWN = bit('down'), UP = bit('up');

function chunkOf(x: number, z: number, blocks: [number, number, number, number][]): Chunk {
  const sorted = blocks.map(([bx, y, bz, sides]) => ({ position: (y * 16 + bz) * 16 + bx, sides }))
    .sort((a, b) => a.position - b.position);
  return {
    x, z,
    biomes: new Uint32Array(256),
    positions: Uint32Array.from(sorted, block => block.position),
    states: new Uint32Array(sorted.length),
    sides: Uint8Array.from(sorted, block => block.sides),
    waterSides: new Uint8Array(sorted.length),
    light: new ChunkLight(new Uint16Array(0), 0),
    fluidCorners: new Uint32Array(sorted.length),
  };
}

function messageOf(...chunks: Chunk[]): Message {
  return { minY: 0, states: ['minecraft:stone'], biomes: ['minecraft:plains'], chunks };
}

// layerAt gives a block for every column of a chunk at a height, with the sides given
function layerAt(y: number, sides: number): [number, number, number, number][] {
  return Array.from({ length: 256 }, (_, i) => [i & 15, y, i >> 4, sides]);
}

// joinedTo gives the sides that a section's passages join to each side, as names
function joinedTo(passages: Uint8Array, section: number): Record<string, string[]> {
  return Object.fromEntries(SIDES.map((side, i) => {
    const joined = passages[section * 6 + i]!;
    return [side, SIDES.filter((_, other) => joined >> other & 1)];
  }));
}

test("chunks that haven't been explored are open from every side to every other", () => {
  const passages = findPassages(messageOf(), { x: 0, z: 0 }, 2);
  expect([...passages]).toEqual(Array(2 * 64 * 6).fill(ALL));
});

test('a floor seen from above and below keeps the space above it apart from the space below', () => {
  const passages = findPassages(messageOf(chunkOf(0, 0, layerAt(8, UP | DOWN))), { x: 0, z: 0 }, 1);
  const sides = ['north', 'south', 'west', 'east'];
  expect(joinedTo(passages, sectionOf(0, 0, 0))).toEqual({
    down: ['down', ...sides], up: ['up', ...sides],
    north: SIDES, south: SIDES, west: SIDES, east: SIDES,
  });
});

test('rock under a floor is closed, as no visible side faces it', () => {
  const passages = findPassages(messageOf(chunkOf(0, 0, layerAt(8, UP))), { x: 0, z: 0 }, 1);
  const sides = ['north', 'south', 'west', 'east'];
  expect(joinedTo(passages, sectionOf(0, 0, 0))).toEqual({
    down: [], up: ['up', ...sides],
    north: ['up', ...sides], south: ['up', ...sides], west: ['up', ...sides], east: ['up', ...sides],
  });
});

test("a side that faces into the next chunk doesn't open that chunk's rock", () => {
  // The chunk to the east is rock under a floor at its top, and the block before it shows its east
  // side, as if there were space there
  const west = chunkOf(0, 0, [[15, 4, 0, bit('east')], ...layerAt(15, UP)]);
  const east = chunkOf(1, 0, layerAt(15, UP));
  const passages = findPassages(messageOf(west, east), { x: 0, z: 0 }, 1);
  expect(joinedTo(passages, sectionOf(1, 0, 0))).toEqual(Object.fromEntries(SIDES.map(side => [side, []])));
});
