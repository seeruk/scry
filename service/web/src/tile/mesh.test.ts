import { expect, test } from 'vitest';
import type { Blocks, Face, Side } from '../looks/asset-pack';
import { SIDES } from '../looks/asset-pack';
import type { BiomeColours } from '../looks/biomes';
import { BlockLooks } from '../looks/block-looks';
import { FaceList } from '../looks/faces';
import { buildMesh, FACE_WORDS, LOWEST_Y, type Mesh } from './mesh';
import { type Chunk, ChunkLight } from './message';

const UP = 1 << 1, EAST = 1 << 5, INSIDE = 1 << 6;
const DAYLIGHT = 0xf0;

const faceOn = (cull: Side | undefined, more: Partial<Face> = {}): Face => ({
  texture: 0,
  corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
  uvs: [[0, 0], [0, 1], [1, 1], [1, 0]],
  layer: 'solid',
  cull,
  shade: 'up',
  ...more,
});

// Stone has a face on every side, then there's grass with a tinted one inside, a lantern that glows
// a bit, and stones that can look 2 ways
const blocks: Blocks = {
  blocks: {
    'minecraft:stone': { '': 0 },
    'minecraft:short_grass': { '': 1 },
    'minecraft:lantern': { 'hanging=false,waterlogged=true': 2 },
    'minecraft:stones': { '': 3 },
  },
  looks: [
    { variants: [{ model: 0, weight: 1 }], tints: [] },
    { variants: [{ model: 1, weight: 1 }], tints: ['grass'] },
    { variants: [{ model: 2, weight: 1 }], tints: [] },
    { variants: [{ model: 3, weight: 1 }, { model: 4, weight: 3 }], tints: [] },
  ],
  models: [[0, 1, 2, 3, 4, 5], [6], [7], [0], [1]],
  faces: [
    ...SIDES.map(side => faceOn(side)),
    faceOn(undefined, { tint: 0, layer: 'cutout' }),
    faceOn(undefined, { light: 9 }),
  ],
  fluids: {
    'minecraft:water': { still: 0, flowing: 0, layer: 'translucent' },
    'minecraft:lava': { still: 0, flowing: 0, layer: 'solid' },
  },
  textures: [{ image: 'textures/0.png', width: 16, height: 16 }],
};
const plains: BiomeColours = { grass: 0x91bd59, foliage: 0x77ab2f, dry_foliage: 0xa37546, water: 0x3f76e4 };
const blockLooks = new BlockLooks(blocks, new FaceList([{ layer: 0, x: 0, y: 0, size: 16 }]));
const looks = { blocks: blockLooks, biome: () => plains };

interface TestBlock {
  x?: number;
  y: number;
  z?: number;
  state: string;
  sides: number;
  water?: number;
  light?: number;
  corners?: number;
}

// meshOf builds the tile at -1, 0 with blocks in its first chunk, from the lowest up. Every space
// has the same light, which is full daylight unless one of the blocks says otherwise.
function meshOf(...placed: TestBlock[]): Mesh {
  const states = [...new Set(placed.map(block => block.state))];
  const light = placed.find(block => block.light !== undefined)?.light ?? DAYLIGHT;
  const chunk: Chunk = {
    x: -8, z: 0,
    biomes: new Uint32Array(256),
    positions: Uint32Array.from(placed, ({ x = 0, y, z = 0 }) => (y * 16 + z) * 16 + x),
    states: Uint32Array.from(placed, block => states.indexOf(block.state)),
    sides: Uint8Array.from(placed, block => block.sides),
    waterSides: Uint8Array.from(placed, block => block.water ?? 0),
    light: new ChunkLight(new Uint8Array(400 * 18 * 18).fill(light), 0),
    fluidCorners: Uint32Array.from(placed, block => block.corners ?? 0),
  };
  return buildMesh({ minY: -64, states, biomes: ['minecraft:plains'], chunks: [chunk] }, { x: -1, z: 0 }, looks);
}

function facesOf(words: Uint32Array) {
  return Array.from({ length: words.length / FACE_WORDS }, (_, i) => {
    const [place, lit, coloured, corners] = words.subarray(i * FACE_WORDS, (i + 1) * FACE_WORDS) as unknown as number[];
    return {
      x: place! & 127, z: place! >> 7 & 127, y: (place! >>> 14) + LOWEST_Y,
      face: lit! & 0xfffff, fromBlocks: lit! >> 20 & 15, daylight: lit! >> 24 & 15,
      colour: coloured! & 0xffffff, depth: coloured! >>> 24, corners,
    };
  });
}

test('only the sides that can be seen are drawn, in the right place', () => {
  const mesh = meshOf({ x: 3, y: 70, z: 5, state: 'minecraft:stone', sides: UP | EAST });
  const faces = facesOf(mesh.solid);
  expect(faces.map(({ face }) => face)).toEqual([SIDES.indexOf('up'), SIDES.indexOf('east')]);
  expect(faces[0]).toMatchObject({ x: 3, y: 6, z: 5, daylight: 15, depth: 0, corners: 0 });
  expect(mesh.translucent).toHaveLength(0);
  expect([mesh.bottom, mesh.top]).toEqual([6, 7]);
});

test("what's inside a block is only drawn if it can be seen into, in its biome's colour", () => {
  const seen = facesOf(meshOf({ y: 70, state: 'minecraft:short_grass', sides: UP | INSIDE }).solid);
  expect(seen.map(({ colour }) => colour)).toEqual([plains.grass]);
  expect(facesOf(meshOf({ y: 70, state: 'minecraft:short_grass', sides: UP }).solid)).toEqual([]);
});

test('a face that glows is never darker than that', () => {
  const lantern = { y: 70, state: 'minecraft:lantern[hanging=false,waterlogged=true]', sides: INSIDE };
  expect(facesOf(meshOf({ ...lantern, light: 0x02 }).solid)[0]!.fromBlocks).toBe(9);
  expect(facesOf(meshOf({ ...lantern, light: 0x0c }).solid)[0]!.fromBlocks).toBe(12);
});

test('a block in water has water on the sides that show it, and not on the rest', () => {
  const lantern = 'minecraft:lantern[hanging=false,waterlogged=true]';
  const atSurface = meshOf({ y: 70, state: lantern, sides: UP | EAST | INSIDE, water: UP });
  expect(facesOf(atSurface.translucent)).toMatchObject([{ face: blockLooks.water.faces[1], colour: plains.water }]);
  expect(meshOf({ y: 70, state: lantern, sides: UP | EAST | INSIDE }).translucent).toHaveLength(0);
});

test("a fluid's corners are as high as its chunk says", () => {
  const water = meshOf({ y: 70, state: 'minecraft:water[level=3]', sides: UP | EAST, corners: 0xff8040c0 });
  const { faces } = blockLooks.water;
  expect(facesOf(water.translucent)).toMatchObject([
    { face: faces[1], corners: 0xff8040c0 }, { face: faces[5], corners: 0xff8040c0 },
  ]);
});

test('a fluid is level without corners from its chunk, and only full if its top is hidden', () => {
  const corners = (state: string, sides: number) => facesOf(meshOf({ y: 70, state, sides }).translucent)[0]!.corners;
  // 8 ninths of a block, and 5 ninths, in 255ths
  expect(corners('minecraft:water[level=0]', UP)).toBe(227 * 0x01010101);
  expect(corners('minecraft:water[level=3]', UP)).toBe(142 * 0x01010101);
  expect(corners('minecraft:water[level=3]', EAST)).toBe(255 * 0x01010101);
});

test("blocks have how deep they're under the water's surface, but the surface doesn't", () => {
  const mesh = meshOf(
    { y: 60, state: 'minecraft:stone', sides: UP },
    { x: 1, y: 60, state: 'minecraft:stone', sides: UP },
    { y: 64, state: 'minecraft:water[level=0]', sides: UP },
    { y: 70, state: 'minecraft:stone', sides: UP },
  );
  expect(facesOf(mesh.solid).map(({ depth }) => depth)).toEqual([5, 0, 0]);
  expect(facesOf(mesh.translucent).map(({ depth }) => depth)).toEqual([0]);
});

test('blocks with several looks vary by position, as often as their weights say', () => {
  const stones = Array.from({ length: 256 * 16 }, (_, i) =>
    ({ x: i & 15, z: i >> 4 & 15, y: i >> 8, state: 'minecraft:stones', sides: 0b11 }));
  const faces = facesOf(meshOf(...stones).solid).map(({ face }) => face);
  expect(faces).toHaveLength(stones.length);
  expect(faces.filter(face => face === 1).length / faces.length).toBeCloseTo(0.75, 1);
  expect(facesOf(meshOf(...stones).solid).map(({ face }) => face)).toEqual(faces);
});

test("a block that the asset pack doesn't have is left out", () => {
  expect(meshOf({ y: 70, state: 'minecraft:unheard_of', sides: UP }).solid).toHaveLength(0);
});
