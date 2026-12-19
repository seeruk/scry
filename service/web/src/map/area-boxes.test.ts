import { describe, expect, it } from 'vitest';
import { TILE_CHUNKS } from '../tile/mesh';
import { type ChunkHeights, distanceInto, type Edge, heightsOf, outlineOf } from './area-boxes';

// Gives how many blocks some bounds cover
const blocksIn = (fills: [number, number, number, number][]) =>
  fills.reduce((sum, [west, north, east, south]) => sum + (east - west) * (south - north), 0);

// Gives a tile at 0, 0 whose chunks have no blocks, but for those given, by their x and z in it
function tile(chunks: { x: number; z: number; bottom: number; top: number }[]): ChunkHeights {
  const chunkBottoms = new Int16Array(TILE_CHUNKS * TILE_CHUNKS), chunkTops = new Int16Array(TILE_CHUNKS * TILE_CHUNKS);
  for (const { x, z, bottom, top } of chunks) {
    chunkBottoms[z * TILE_CHUNKS + x] = bottom;
    chunkTops[z * TILE_CHUNKS + x] = top;
  }
  return { pos: { x: 0, z: 0 }, chunkBottoms, chunkTops };
}

describe('outlineOf', () => {
  it('outlines a rectangle with an edge on each side, facing into it', () => {
    const { fills, edges } = outlineOf([[0, 0, 15, 31]]);

    expect(fills).toEqual([[0, 0, 16, 32]]);
    expect(edges).toEqual(expect.arrayContaining<Edge>([
      { from: [0, 0], to: [0, 32], inward: [1, 0], turns: [false, false] },
      { from: [16, 0], to: [16, 32], inward: [-1, 0], turns: [false, false] },
      { from: [0, 0], to: [16, 0], inward: [0, 1], turns: [false, false] },
      { from: [0, 32], to: [16, 32], inward: [0, -1], turns: [false, false] },
    ]));
    expect(edges).toHaveLength(4);
  });

  it('fills overlapping rectangles without filling any block twice', () => {
    const { fills, edges } = outlineOf([[0, 0, 9, 9], [5, 5, 14, 14]]);

    expect(blocksIn(fills)).toBe(100 + 100 - 25);
    expect(edges).toHaveLength(8);
  });

  it('turns into an L shape where its outline goes around the inside corner', () => {
    const { edges } = outlineOf([[0, 0, 47, 15], [0, 16, 15, 47]]);

    expect(edges).toHaveLength(6);
    expect(edges).toEqual(expect.arrayContaining<Edge>([
      { from: [16, 16], to: [16, 48], inward: [-1, 0], turns: [true, false] },
      { from: [16, 16], to: [48, 16], inward: [0, -1], turns: [true, false] },
    ]));
    expect(edges.filter(({ turns }) => turns.includes(true))).toHaveLength(2);
  });

  it('outlines the hole in a ring, facing away from it', () => {
    const { edges } = outlineOf([[0, 0, 29, 9], [0, 20, 29, 29], [0, 10, 9, 19], [20, 10, 29, 19]]);

    expect(edges).toHaveLength(8);
    expect(edges).toEqual(expect.arrayContaining<Edge>([
      { from: [10, 10], to: [10, 20], inward: [-1, 0], turns: [true, true] },
      { from: [10, 20], to: [20, 20], inward: [0, 1], turns: [true, true] },
    ]));
  });
});

describe('heightsOf', () => {
  it('gives how low and high the chunks in an area go', () => {
    const tiles = [tile([{ x: 0, z: 0, bottom: 40, top: 70 }, { x: 1, z: 0, bottom: 55, top: 90 }])];

    expect(heightsOf([[0, 0, 31, 15]], tiles)).toEqual({ bottom: 40, top: 90 });
  });

  it('leaves out chunks that are outside the area', () => {
    const tiles = [tile([{ x: 0, z: 0, bottom: 40, top: 70 }, { x: 2, z: 0, bottom: 10, top: 200 }])];

    expect(heightsOf([[0, 0, 15, 15]], tiles)).toEqual({ bottom: 40, top: 70 });
  });

  it('gives nothing for an area with no blocks under it', () => {
    expect(heightsOf([[0, 0, 15, 15]], [tile([])])).toBeUndefined();
  });
});

describe('distanceInto', () => {
  const down = { from: [5, 100, 5], way: [0, -1, 0] } as const;

  it('gives how far along a ray it goes into a box', () => {
    expect(distanceInto(down, [0, 60, 0], [10, 70, 10])).toBe(30);
  });

  it('goes into a box with no height, as a lid is', () => {
    expect(distanceInto(down, [0, 63, 0], [10, 63, 10])).toBe(37);
  });

  it('goes into a box through its side', () => {
    const ray = { from: [-10, 70, 5], way: [1, -1, 0] } as const;

    expect(distanceInto(ray, [0, 0, 0], [10, 65, 10])).toBe(10);
  });

  it('gives nothing for a box the ray goes past', () => {
    expect(distanceInto(down, [6, 60, 0], [10, 70, 10])).toBeUndefined();
  });
});
