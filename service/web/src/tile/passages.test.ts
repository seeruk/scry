import { expect, test } from 'vitest';
import { type Chunk, ChunkLight, type Message } from './message';
import { sectionOf, TILE_CHUNKS } from './mesh';
import { tilePassages } from './passages';

const ALL = 0b111111;

// chunkOf makes a chunk with no blocks, and the passages given for each of its sections
function chunkOf(x: number, z: number, ...sections: number[][]): Chunk {
  return {
    x, z,
    biomes: new Uint32Array(256),
    positions: new Uint32Array(),
    states: new Uint32Array(),
    sides: new Uint8Array(),
    waterSides: new Uint8Array(),
    light: new ChunkLight(new Uint16Array(), 0),
    fluidCorners: new Uint32Array(),
    passages: Uint8Array.from(sections.flat()),
  };
}

function messageOf(...chunks: Chunk[]): Message {
  return { minY: 0, states: [], biomes: ['minecraft:plains'], chunks };
}

// sectionAt gives the passages of one of a tile's sections
function sectionAt(passages: Uint8Array, x: number, layer: number, z: number): number[] {
  const at = sectionOf(x, layer, z) * 6;
  return [...passages.subarray(at, at + 6)];
}

test("chunks that haven't been explored are open from every side to every other", () => {
  const passages = tilePassages(messageOf(), { x: 0, z: 0 }, 2);
  expect([...passages]).toEqual(Array(2 * TILE_CHUNKS * TILE_CHUNKS * 6).fill(ALL));
});

test("a chunk's sections have its passages, in its place in the tile", () => {
  const passages = tilePassages(messageOf(chunkOf(3, 5, [1, 2, 3, 4, 5, 6], [6, 5, 4, 3, 2, 1])), { x: 0, z: 0 }, 2);
  expect(sectionAt(passages, 3, 0, 5)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(sectionAt(passages, 3, 1, 5)).toEqual([6, 5, 4, 3, 2, 1]);
  expect(sectionAt(passages, 5, 0, 3)).toEqual(Array(6).fill(ALL));
});

test("sections above a chunk's passages are open from every side to every other", () => {
  const passages = tilePassages(messageOf(chunkOf(0, 0, [0, 0, 0, 0, 0, 0])), { x: 0, z: 0 }, 3);
  expect(sectionAt(passages, 0, 0, 0)).toEqual(Array(6).fill(0));
  expect(sectionAt(passages, 0, 1, 0)).toEqual(Array(6).fill(ALL));
  expect(sectionAt(passages, 0, 2, 0)).toEqual(Array(6).fill(ALL));
});

test("chunks are placed in a tile that isn't at 0, 0", () => {
  const passages = tilePassages(messageOf(chunkOf(-7, 9, [0, 0, 0, 0, 0, 0])), { x: -1, z: 1 }, 1);
  expect(sectionAt(passages, 1, 0, 1)).toEqual(Array(6).fill(0));
});
