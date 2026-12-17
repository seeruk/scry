import { expect, test } from 'vitest';
import type { Blocks, Face, Layer, Side } from '../looks/asset-pack';
import { SIDES } from '../looks/asset-pack';
import type { BiomeColours } from '../looks/biomes';
import { BlockLooks, DARKNESS } from '../looks/block-looks';
import { FACINGS, FaceList } from '../looks/faces';
import {
  buildMesh, FACE_WORDS, LEVEL_HILLSHADE, LIGHT_BITS, LIGHT_STEPS, LOWEST_Y, type Mesh, type MeshOptions, orderFor,
  ORDERS, runsBackToFront, runsShown, sectionOf, TILE_CHUNKS,
} from './mesh';
import { type Chunk, ChunkLight, FACED } from './message';

const DOWN = 1 << 0, UP = 1 << 1, EAST = 1 << 5, INSIDE = 1 << 6;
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
    'minecraft:sugar_cane': { '': 4 },
  },
  looks: [
    { variants: [{ model: 0, weight: 1 }], tints: [] },
    { variants: [{ model: 1, weight: 1 }], tints: ['grass'] },
    { variants: [{ model: 2, weight: 1 }], tints: [] },
    { variants: [{ model: 3, weight: 1 }, { model: 4, weight: 3 }], tints: [] },
    { variants: [{ model: 5, weight: 1 }], tints: [] },
  ],
  models: [[0, 1, 2, 3, 4, 5], [6], [7], [0], [1], [8]],
  faces: [
    ...SIDES.map(side => faceOn(side)),
    faceOn(undefined, { tint: 0, layer: 'cutout' }),
    faceOn(undefined, { light: 9 }),
    faceOn(undefined, { corners: [[0, 1, 0.5], [0, 0, 0.5], [1, 0, 0.5], [1, 1, 0.5]], shade: 'north' }),
  ],
  fluids: {
    'minecraft:water': { still: 0, flowing: 0, layer: 'translucent' },
    'minecraft:lava': { still: 0, flowing: 0, layer: 'solid' },
  },
  textures: [{ image: 'textures/0.png', width: 16, height: 16 }],
};
const plains: BiomeColours = { grass: 0x91bd59, foliage: 0x77ab2f, dry_foliage: 0xa37546, water: 0x3f76e4 };
// The second cell is the missing texture's
const faceList = new FaceList([0, 16].map(x => ({ layer: 0, x, y: 0, size: 16 })));
const blockLooks = new BlockLooks(blocks, faceList);
const looks = { blocks: blockLooks, biome: () => plains };

const SMOOTH: MeshOptions = { smoothLighting: true, showMissing: false };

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

// meshOf builds the tile at -1, 0 with blocks in its first chunk, from the lowest up, with smooth
// lighting. Every space has the same light, which is full daylight unless one of the blocks says
// otherwise, and they're all open but the blocks' own, unless a block can be seen into.
function meshOf(...placed: TestBlock[]): Mesh {
  return meshWith(SMOOTH, ...placed);
}

function meshWith(options: MeshOptions, ...placed: TestBlock[]): Mesh {
  return meshAround(options, [], ...placed);
}

// meshAround is meshWith, with no visible side facing the `unfaced` spaces, as X, Y, and Z
function meshAround(options: MeshOptions, unfaced: [number, number, number][], ...placed: TestBlock[]): Mesh {
  const states = [...new Set(placed.map(block => block.state))];
  const light = placed.find(block => block.light !== undefined)?.light ?? DAYLIGHT;
  const spaces = new Uint16Array(400 * 18 * 18).fill(FACED | light);
  const spaceAt = (x: number, y: number, z: number) => ((y + 1) * 18 + z + 1) * 18 + x + 1;
  for (const { x = 0, y, z = 0, sides } of placed) {
    if (!(sides & INSIDE)) spaces[spaceAt(x, y, z)] = 0;
  }
  for (const [x, y, z] of unfaced) spaces[spaceAt(x, y, z)] = 0;
  const chunk: Chunk = {
    x: -8, z: 0,
    biomes: new Uint32Array(256),
    positions: Uint32Array.from(placed, ({ x = 0, y, z = 0 }) => (y * 16 + z) * 16 + x),
    states: Uint32Array.from(placed, block => states.indexOf(block.state)),
    sides: Uint8Array.from(placed, block => block.sides),
    waterSides: Uint8Array.from(placed, block => block.water ?? 0),
    light: new ChunkLight(spaces, 0),
    fluidCorners: Uint32Array.from(placed, block => block.corners ?? 0),
    passages: new Uint8Array(),
  };
  const message = { minY: -64, states, biomes: ['minecraft:plains'], chunks: [chunk] };
  return buildMesh(message, { x: -1, z: 0 }, looks, options);
}

// facesOf reads the faces in a layer of a mesh. The light from blocks and daylight are the first
// corner's, and `daylights` has every corner's.
function facesOf(mesh: Mesh, layer: Layer) {
  const { words } = mesh[layer];
  return Array.from({ length: words.length / FACE_WORDS }, (_, i) => {
    const [place, picked, third, fourth] = words.subarray(i * FACE_WORDS, (i + 1) * FACE_WORDS) as unknown as number[];
    const face = picked! & 0x3ffff;
    const { daylights, fromBlocks, corners } = faceList.looks[face]!.isFluid
      ? fluidLight(third!, fourth!)
      : { daylights: lightAtCorners(third!), fromBlocks: lightAtCorners(fourth!), corners: 0 };
    return {
      x: place! & 127, z: place! >> 7 & 127, y: (place! >>> 14 & 4095) + LOWEST_Y, hillshade: place! >>> 26,
      face, blocked: picked! >>> 18 & 255, depth: picked! >>> 26,
      colour: mesh.tints[third! >>> 28 | fourth! >>> 28 << 4], corners,
      daylights, daylight: daylights[0], fromBlocks: fromBlocks[0],
    };
  });
}

// lightAtCorners reads the light at each corner of a face, in levels
function lightAtCorners(word: number): number[] {
  return [0, 1, 2, 3].map(corner => (word >> corner * LIGHT_BITS & 2 ** LIGHT_BITS - 1) / LIGHT_STEPS);
}

// fluidLight reads the light and corners' heights of a fluid's face
function fluidLight(third: number, fourth: number) {
  const level = (shift: number) => (fourth >> shift & 2 ** LIGHT_BITS - 1) / LIGHT_STEPS;
  return {
    daylights: Array<number>(4).fill(level(8)),
    fromBlocks: Array<number>(4).fill(level(8 + LIGHT_BITS)),
    corners: ((third & 0xffffff) | (fourth & 255) << 24) >>> 0,
  };
}

test('only the sides that can be seen are drawn, in the right place', () => {
  const mesh = meshOf({ x: 3, y: 70, z: 5, state: 'minecraft:stone', sides: UP | EAST });
  const faces = facesOf(mesh, 'solid');
  expect(faces.map(({ face }) => face)).toEqual([SIDES.indexOf('up'), SIDES.indexOf('east')]);
  expect(faces[0]).toMatchObject({ x: 3, y: 6, z: 5, daylight: 15, depth: 0, corners: 0 });
  expect(mesh.cutout.words).toHaveLength(0);
  expect(mesh.translucent.words).toHaveLength(0);
  expect([mesh.bottom, mesh.top]).toEqual([6, 7]);
});

test('faces are grouped by the way they point, then by section, in the order they were added within each', () => {
  const mesh = meshOf(
    { x: 0, y: 70, state: 'minecraft:sugar_cane', sides: INSIDE },
    { x: 1, y: 70, state: 'minecraft:stone', sides: UP },
    { x: 2, y: 20, state: 'minecraft:stone', sides: UP },
    { x: 3, y: 70, state: 'minecraft:stone', sides: UP },
  );
  expect(facesOf(mesh, 'solid').map(({ x }) => x)).toEqual([2, 1, 3, 0]);
  const { ends } = mesh.solid, sections = ends.length / FACINGS;
  expect(sections).toBe(sectionOf(0, 5, 0));
  const groups = [...ends].flatMap((end, i) => {
    const count = end - (i === 0 ? 0 : ends[i - 1]!);
    return count === 0 ? [] : [[Math.floor(i / sections), i % sections, count]];
  });
  expect(groups).toEqual([
    [SIDES.indexOf('up'), sectionOf(0, 1, 0), 1],
    [SIDES.indexOf('up'), sectionOf(0, 4, 0), 2],
    [SIDES.indexOf('south'), sectionOf(0, 4, 0), 1],
  ]);
});

test('translucent faces are grouped by section, chunk by chunk, with every way they point together', () => {
  const mesh = meshOf(
    { x: 2, y: 20, state: 'minecraft:water', sides: UP | EAST },
    { x: 1, y: 70, state: 'minecraft:water', sides: UP },
    { x: 3, y: 70, state: 'minecraft:water', sides: UP | EAST },
  );
  expect(facesOf(mesh, 'translucent').map(({ x }) => x)).toEqual([2, 2, 1, 3, 3]);
  const { ends } = mesh.translucent;
  expect(ends).toHaveLength(mesh.layers * TILE_CHUNKS * TILE_CHUNKS);
  // The blocks are 1 and 4 sections up, in the tile's first chunk, whose sections come first
  expect([...ends.subarray(0, mesh.layers)]).toEqual([0, 2, 2, 2, 5]);
});

test('translucent faces have an order for each other quarter turn, keeping layers from the bottom up', () => {
  // The first block's 2 faces are 0 and 1, and the others' are 2, 3, and 4, in the order they're in
  const mesh = meshOf(
    { x: 1, y: 70, state: 'minecraft:water', sides: UP | EAST },
    { x: 2, y: 70, state: 'minecraft:water', sides: UP },
    { x: 1, y: 70, z: 1, state: 'minecraft:water', sides: UP },
    { x: 0, y: 71, state: 'minecraft:water', sides: UP },
  );
  const inOrder = (order: number) => Array.from({ length: 5 }, (_, i) => mesh.orders[i * ORDERS + order - 1]);
  expect(orderFor(true, true)).toBe(0);
  expect(inOrder(orderFor(false, true))).toEqual([2, 0, 1, 3, 4]);
  expect(inOrder(orderFor(true, false))).toEqual([3, 0, 1, 2, 4]);
  expect(inOrder(orderFor(false, false))).toEqual([3, 2, 0, 1, 4]);
});

test('translucent runs go a chunk at a time, from the furthest to the nearest', () => {
  // Every chunk has one face, in its only section
  const ends = Uint32Array.from({ length: 64 }, (_, i) => i + 1);
  const every = new Uint8Array(64).fill(1);
  expect(runsBackToFront(ends, 1, every, true, true)).toEqual([[0, 64]]);
  expect(runsBackToFront(ends, 1, every, false, true).slice(0, 3)).toEqual([[7, 8], [6, 7], [5, 6]]);
  expect(runsBackToFront(ends, 1, every, true, false).slice(0, 2)).toEqual([[56, 64], [48, 56]]);
});

test("a chunk's translucent run goes from its lowest seen section to its highest, skipping those not seen", () => {
  // 3 sections high, and only the first chunk has faces, 1 in each section
  const ends = new Uint32Array(3 * 64).fill(3);
  ends.set([1, 2, 3]);
  const seen = new Uint8Array(3 * 64);
  seen[sectionOf(0, 0, 0)] = 1;
  seen[sectionOf(0, 2, 0)] = 1;
  expect(runsBackToFront(ends, 3, seen, true, true)).toEqual([[0, 3]]);
  seen[sectionOf(0, 0, 0)] = 0;
  expect(runsBackToFront(ends, 3, seen, true, true)).toEqual([[2, 3]]);
  expect(runsBackToFront(ends, 3, new Uint8Array(3 * 64), true, true)).toEqual([]);
});

test('a tile with nothing that can be seen in it has no faces', () => {
  const mesh = meshOf();
  expect(mesh.layers).toBe(0);
  expect(mesh.solid.words).toHaveLength(0);
  expect(mesh.solid.ends).toHaveLength(0);
});

test('runs of faces have the ways that are shown, in sections that were seen, joining those side by side', () => {
  // 2 sections for each way
  const ends = Uint32Array.of(0, 1, 2, 3, 3, 3, 4, 6, 7, 7, 7, 7, 8, 9);
  const both = Uint8Array.of(1, 1);
  expect(runsShown(ends, [false, true, true, true, false, false, true], both, 10)).toEqual([[1, 6], [7, 9]]);
  expect(runsShown(ends, [true, false, false, false, true, true, false], both, 10)).toEqual([[0, 1], [6, 7]]);
  expect(runsShown(ends, [false, false, true, false, false, true, false], both, 10)).toEqual([]);
  expect(runsShown(ends, [false, true, true, true, false, false, true], Uint8Array.of(0, 1), 10)).toEqual([[2, 3], [4, 6], [8, 9]]);
});

test('runs with the fewest faces between them are joined, so there are no more than the most', () => {
  // 2 sections for each way
  const ends = Uint32Array.of(0, 1, 2, 3, 3, 3, 4, 6, 7, 7, 7, 7, 8, 9);
  const shown = [false, true, true, true, false, false, true], second = Uint8Array.of(0, 1);
  expect(runsShown(ends, shown, second, 2)).toEqual([[2, 6], [8, 9]]);
  expect(runsShown(ends, shown, second, 1)).toEqual([[2, 9]]);
});

test("what's inside a block is only drawn if it can be seen into, in its biome's colour", () => {
  const seen = meshOf({ y: 70, state: 'minecraft:short_grass', sides: UP | INSIDE });
  expect(facesOf(seen, 'cutout').map(({ colour }) => colour)).toEqual([plains.grass]);
  expect(seen.solid.words).toHaveLength(0);
  expect(facesOf(meshOf({ y: 70, state: 'minecraft:short_grass', sides: UP }), 'cutout')).toEqual([]);
});

test('a face that glows is never darker than that', () => {
  const lantern = { y: 70, state: 'minecraft:lantern[hanging=false,waterlogged=true]', sides: INSIDE };
  expect(facesOf(meshOf({ ...lantern, light: 0x02 }), 'solid')[0]!.fromBlocks).toBe(9);
  expect(facesOf(meshOf({ ...lantern, light: 0x0c }), 'solid')[0]!.fromBlocks).toBe(12);
});

test('a block in water has water on the sides that show it, and not on the rest', () => {
  const lantern = 'minecraft:lantern[hanging=false,waterlogged=true]';
  const atSurface = meshOf({ y: 70, state: lantern, sides: UP | EAST | INSIDE, water: UP });
  expect(facesOf(atSurface, 'translucent')).toMatchObject([{ face: blockLooks.water.faces[1], colour: plains.water }]);
  expect(meshOf({ y: 70, state: lantern, sides: UP | EAST | INSIDE }).translucent.words).toHaveLength(0);
});

test("a fluid's corners are as high as its chunk says", () => {
  const water = meshOf({ y: 70, state: 'minecraft:water[level=3]', sides: UP | EAST, corners: 0xff8040c0 });
  const { faces } = blockLooks.water;
  expect(facesOf(water, 'translucent')).toMatchObject([
    { face: faces[1], corners: 0xff8040c0 }, { face: faces[5], corners: 0xff8040c0 },
  ]);
});

test("a fluid's face has its light as well as its corners' heights", () => {
  const water = meshOf({ y: 70, state: 'minecraft:water[level=3]', sides: UP, corners: 0xff8040c0, light: 0x9c });
  expect(facesOf(water, 'translucent')).toMatchObject([{ corners: 0xff8040c0, daylight: 9, fromBlocks: 12 }]);
});

test("blocks have how deep they're under the water's surface, but the surface doesn't", () => {
  const mesh = meshOf(
    { y: 60, state: 'minecraft:stone', sides: UP },
    { x: 1, y: 60, state: 'minecraft:stone', sides: UP },
    { y: 64, state: 'minecraft:water[level=0]', sides: UP },
    { y: 70, state: 'minecraft:stone', sides: UP },
  );
  expect(facesOf(mesh, 'solid').map(({ depth }) => depth)).toEqual([5, 0, 0]);
  expect(facesOf(mesh, 'translucent').map(({ depth }) => depth)).toEqual([0]);
});

test("blocks under water that hangs over them aren't under its surface", () => {
  const depths = (...placed: TestBlock[]) => facesOf(meshOf(...placed), 'solid').map(({ depth }) => depth);
  // Water falling off an edge, which can be seen from below
  const ground = { y: 64, state: 'minecraft:stone', sides: UP };
  expect(depths(ground, { y: 80, state: 'minecraft:water[level=0]', sides: UP | DOWN })).toEqual([0]);
  // Water on a ledge, which is in the water
  const ledge = { y: 79, state: 'minecraft:stone', sides: DOWN };
  expect(depths(ground, ledge, { y: 80, state: 'minecraft:water[level=0]', sides: UP })).toEqual([0, 2]);
  // A block deep in the water shows none of it, but it's still in it
  const lantern = { y: 70, state: 'minecraft:lantern[hanging=false,waterlogged=true]', sides: INSIDE };
  expect(depths(ground, lantern, { y: 80, state: 'minecraft:water[level=0]', sides: UP })).toEqual([17, 11]);
});

test('blocks with several looks vary by position, as often as their weights say', () => {
  const stones = Array.from({ length: 256 * 16 }, (_, i) =>
    ({ x: i & 15, z: i >> 4 & 15, y: i >> 8, state: 'minecraft:stones', sides: 0b11 }));
  const faces = facesOf(meshOf(...stones), 'solid').map(({ face }) => face);
  expect(faces).toHaveLength(stones.length);
  expect(faces.filter(face => face === 1).length / faces.length).toBeCloseTo(0.75, 1);
  expect(facesOf(meshOf(...stones), 'solid').map(({ face }) => face)).toEqual(faces);
});

test("a block that the asset pack doesn't have is left out, unless missing blocks are shown", () => {
  const unheardOf = { y: 70, state: 'minecraft:unheard_of', sides: UP | EAST };
  expect(meshOf(unheardOf).solid.words).toHaveLength(0);
  const shown = facesOf(meshWith({ smoothLighting: true, showMissing: true }, unheardOf), 'solid');
  expect(shown.map(({ face }) => face)).toEqual([blockLooks.missing.faces[1], blockLooks.missing.faces[5]]);
});

// The missing cube's faces point the way they're culled, unlike the test blocks'
test('faces that point down are left out, as no view sees them', () => {
  const missing = { y: 70, state: 'minecraft:unheard_of', sides: DOWN | UP };
  const faces = facesOf(meshWith({ smoothLighting: true, showMissing: true }, missing), 'solid');
  expect(faces.map(({ face }) => face)).toEqual([blockLooks.missing.faces[1]]);
});

test('darkness is drawn as a black cube, on the sides that can be seen', () => {
  const faces = facesOf(meshOf({ y: 70, state: DARKNESS, sides: UP | EAST }), 'solid');
  const sides = faces.map(({ face }) => blockLooks.faces.looks[face]!.cull);
  expect(sides).toEqual([SIDES.indexOf('up'), SIDES.indexOf('east')]);
  expect(faces.map(({ colour }) => colour)).toEqual([0, 0]);
});

test("with smooth lighting, a face's corners are darker where blocks meet, and not without it", () => {
  // The top of a block, with another a step up to its east
  const ground = { x: 1, y: 70, z: 1, state: 'minecraft:stone', sides: UP };
  const step = { x: 2, y: 71, z: 1, state: 'minecraft:stone', sides: UP };
  const [top] = facesOf(meshOf(ground, step), 'solid');
  const corners = [0, 1, 2, 3].map(corner => ({
    x: blocks.faces[SIDES.indexOf('up')]!.corners[corner]![0],
    blocked: top!.blocked >> corner * 2 & 3,
  }));
  expect(corners.filter(({ x }) => x === 1).map(({ blocked }) => blocked)).toEqual([1, 1]);
  expect(corners.filter(({ x }) => x === 0).map(({ blocked }) => blocked)).toEqual([0, 0]);

  const flat = facesOf(meshWith({ smoothLighting: false, showMissing: false }, ground, step), 'solid')[0]!;
  expect([flat.blocked, flat.daylights]).toEqual([0, [15, 15, 15, 15]]);
});

test("with smooth lighting, a face's corners aren't darker at an edge with nothing past it", () => {
  // The top of a block at the edge of a platform, where nothing faces the air past it to the east
  const ground = { x: 1, y: 70, z: 1, state: 'minecraft:stone', sides: UP | EAST };
  const [top] = facesOf(meshAround(SMOOTH, [[2, 71, 0], [2, 71, 1], [2, 71, 2]], ground), 'solid');
  expect(top!.blocked).toBe(0);
});

test("fluids aren't smoothly lit, as in the game", () => {
  const lava = { x: 1, y: 70, z: 1, state: 'minecraft:lava[level=0]', sides: UP };
  const step = { x: 2, y: 71, z: 1, state: 'minecraft:stone', sides: UP };
  const [top] = facesOf(meshOf(lava, step), 'solid');
  expect(top!.blocked).toBe(0);
});

test("only blocks that cover their column from above are hillshaded around, as in reliefs", () => {
  const ground = [0, 1, 2].map(x => ({ x, y: 70, z: 1, state: 'minecraft:stone', sides: UP }));
  const hillshades = (above: TestBlock) =>
    facesOf(meshOf(...ground, above), 'solid').filter(({ y }) => y === 70 - 64).map(({ hillshade }) => hillshade);
  const level = [LEVEL_HILLSHADE, LEVEL_HILLSHADE, LEVEL_HILLSHADE];
  expect(hillshades({ x: 1, y: 71, z: 1, state: 'minecraft:sugar_cane', sides: UP | INSIDE })).toEqual(level);
  expect(hillshades({ x: 1, y: 71, z: 1, state: 'minecraft:stone', sides: UP })).not.toEqual(level);
});

test("fluids are level for hillshading, however far they've flowed", () => {
  const lava = [0, 7, 0].map((level, x) => ({ x, y: 70, z: 1, state: `minecraft:lava[level=${level}]`, sides: UP }));
  const hillshades = facesOf(meshOf(...lava), 'solid').map(({ hillshade }) => hillshade);
  expect(hillshades).toEqual([LEVEL_HILLSHADE, LEVEL_HILLSHADE, LEVEL_HILLSHADE]);
});

test("with smooth lighting, a face's corners have the light in the next chunk too", () => {
  // The tops of two blocks either side of the edge between the tile's first two chunks, with less
  // daylight over the east one
  const [top] = facesOf(meshOfChunks(chunkWithTops(-8, [15, 1, 15]), chunkWithTops(-7, [0, 1, 13])), 'solid');
  expect(daylightOnTop(top!, 1)).toEqual([14, 14]);
  expect(daylightOnTop(top!, 0)).toEqual([15, 15]);
});

test("with smooth lighting, a face's corners carry on the light past the tile's edge", () => {
  // The tops of the last two blocks before the tile's east edge, with less daylight further east
  const [, top] = facesOf(meshOfChunks(chunkWithTops(-1, [14, 1, 14], [15, 1, 12])), 'solid');
  expect(daylightOnTop(top!, 1)).toEqual([11, 11]);
  expect(daylightOnTop(top!, 0)).toEqual([13, 13]);
});

test("with smooth lighting, a face's corners keep the fractions of the light they average", () => {
  // The top of a block with less daylight over the blocks to its east, south, and south-east
  const [top] = facesOf(meshOfChunks(chunkWithTops(-8, [1, 1, 14], [2, 1, 13], [1, 2, 13], [2, 2, 13])), 'solid');
  expect(daylightOnTop(top!, 1)).toEqual([13.5, 13.25]);
});

// meshOfChunks builds the tile at -1, 0 from chunks of stone, with smooth lighting
test('a tile has at most 256 tints, and the faces past them take the closest', () => {
  // A grey for each biome, from black to white, then one that's nearly the middle grey
  const greys = Array.from({ length: 256 }, (_, i) => i * 0x010101);
  const biomes = [...greys, 0x7f7f80].map(String);
  const message = {
    minY: -64, states: ['minecraft:short_grass'], biomes,
    chunks: [chunkOfGrass(-8, greys.map((_, i) => i)), chunkOfGrass(-7, [256])],
  };
  const biome = (grass: string) => ({ ...plains, grass: Number(grass) });
  const mesh = buildMesh(message, { x: -1, z: 0 }, { ...looks, biome }, SMOOTH);
  expect(Array.from(mesh.tints)).toEqual(greys);
  expect(facesOf(mesh, 'cutout').at(-1)!.colour).toBe(0x7f7f7f);
});

test('each chunk has how low and high its blocks go, and chunks without any have none', () => {
  const mesh = meshOfChunks(chunkWithTops(-8, [1, 1, 15]), chunkWithTops(-6, [2, 2, 15]));
  const blocks = (x: number) => [mesh.chunkBottoms[sectionOf(x, 0, 0)], mesh.chunkTops[sectionOf(x, 0, 0)]];
  expect(blocks(0)).toEqual([6, 7]);
  expect(blocks(2)).toEqual([6, 7]);
  expect(blocks(1)).toEqual([0, 0]);
});

function meshOfChunks(...chunks: Chunk[]): Mesh {
  const message = { minY: -64, states: ['minecraft:stone'], biomes: ['minecraft:plains'], chunks };
  return buildMesh(message, { x: -1, z: 0 }, looks, SMOOTH);
}

// chunkWithTops makes a chunk with blocks of stone at a Y of 70, from the lowest place, with only
// their tops visible. Each is given as its X, its Z, and the daylight in the space above it.
function chunkWithTops(chunkX: number, ...tops: [number, number, number][]): Chunk {
  const spaces = new Uint16Array(400 * 18 * 18);
  for (const [x, z, daylight] of tops) spaces[(72 * 18 + z + 1) * 18 + x + 1] = FACED | daylight << 4;
  return {
    x: chunkX, z: 0,
    biomes: new Uint32Array(256),
    positions: Uint32Array.from(tops, ([x, z]) => (70 * 16 + z) * 16 + x),
    states: new Uint32Array(tops.length),
    sides: new Uint8Array(tops.length).fill(UP),
    waterSides: new Uint8Array(tops.length),
    light: new ChunkLight(spaces, 0),
    fluidCorners: new Uint32Array(tops.length),
    passages: new Uint8Array(),
  };
}

// chunkOfGrass makes a chunk with grass at a Y of 70, from the lowest place, that can be seen
// into. There's grass in a column for each of `biomes`, from the first, in that biome.
function chunkOfGrass(chunkX: number, biomes: number[]): Chunk {
  const spaces = new Uint16Array(400 * 18 * 18);
  biomes.forEach((_, column) => spaces[(71 * 18 + (column >> 4) + 1) * 18 + (column & 15) + 1] = FACED | DAYLIGHT);
  return {
    x: chunkX, z: 0,
    biomes: Uint32Array.from({ length: 256 }, (_, column) => biomes[column] ?? 0),
    positions: Uint32Array.from(biomes, (_, column) => 70 * 256 + column),
    states: new Uint32Array(biomes.length),
    sides: new Uint8Array(biomes.length).fill(INSIDE),
    waterSides: new Uint8Array(biomes.length),
    light: new ChunkLight(spaces, 0),
    fluidCorners: new Uint32Array(biomes.length),
    passages: new Uint8Array(),
  };
}

// daylightOnTop gives the daylight at the corners of a top that are at its west, if `x` is 0, or
// east, if it's 1, from north to south
function daylightOnTop(top: ReturnType<typeof facesOf>[number], x: number): number[] {
  const { corners } = blocks.faces[SIDES.indexOf('up')]!;
  const onSide = [0, 1, 2, 3].filter(corner => corners[corner]![0] === x);
  onSide.sort((a, b) => corners[a]![2] - corners[b]![2]);
  return onSide.map(corner => top.daylights[corner]!);
}
