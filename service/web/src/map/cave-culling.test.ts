import { expect, test } from 'vitest';
import { SIDES } from '../looks/asset-pack';
import { sectionOf, TILE_CHUNKS } from '../tile/mesh';
import { Camera } from './camera';
import { CaveCulling, type CulledTile } from './cave-culling';

// Isometric cameras here look from the south-east, so they look into tiles' tops, and their south
// and east sides. Tiles are given the passages of each of their layers, from the bottom up, with
// every section in a layer the same.

const ALL = 0b111111;
const bit = (side: string) => 1 << SIDES.indexOf(side as never);

function cameraWith(yaw: number, pitch: number): Camera {
  const camera = new Camera();
  Object.assign(camera, { width: 1200, height: 800, zoom: 4, yaw, pitch });
  return camera;
}

const topDown = () => cameraWith(0, Math.PI / 2);
const isometric = () => cameraWith(Math.PI / 4, Math.PI / 6);

// tileOf makes a tile, with passages where each layer's sections join the sides that `layers`
// gives for each side they're come into through, in the order of SIDES
function tileOf(x: number, z: number, ...layers: number[][]): CulledTile & { passages: Uint8Array } {
  const passages = new Uint8Array(layers.length * TILE_CHUNKS * TILE_CHUNKS * 6);
  layers.forEach((joined, layer) => {
    for (let section = 0; section < TILE_CHUNKS * TILE_CHUNKS; section++) {
      passages.set(joined, (layer * TILE_CHUNKS * TILE_CHUNKS + section) * 6);
    }
  });
  return { pos: { x, z }, layers: layers.length, passages };
}

// seenIn lists the sections seen in a layer of a tile, as their chunks' X and Z
function seenIn(caves: CaveCulling, tile: CulledTile, layer: number): [number, number][] {
  const seen = caves.seenIn(tile)!;
  const listed: [number, number][] = [];
  for (let z = 0; z < TILE_CHUNKS; z++) {
    for (let x = 0; x < TILE_CHUNKS; x++) {
      if (seen[sectionOf(x, layer, z)]) listed.push([x, z]);
    }
  }
  return listed;
}

const open = Array<number>(6).fill(ALL);
// Rock is closed from every side
const rock = Array<number>(6).fill(0);
// A floor joins the space above it to the sides, but not to the bottom
const floor = SIDES.map(side => side === 'down' ? 0 : ALL & ~bit('down'));
// A tunnel only goes east and west
const tunnel = SIDES.map(side => side === 'east' || side === 'west' ? bit('east') | bit('west') : 0);
const everyChunk = Array.from({ length: TILE_CHUNKS * TILE_CHUNKS }, (_, i): [number, number] => [i % 8, i >> 3]);

test('the camera sees every section of tiles that are open all the way down', () => {
  const caves = new CaveCulling();
  const tile = tileOf(0, 0, open, open);
  caves.add(tile, tile.passages);
  caves.lookFrom(topDown());
  expect(seenIn(caves, tile, 0)).toEqual(everyChunk);
  expect(seenIn(caves, tile, 1)).toEqual(everyChunk);
});

test('sections under a floor are only seen from the sides of the tile that face the camera', () => {
  const caves = new CaveCulling();
  const tile = tileOf(0, 0, rock, floor);
  caves.add(tile, tile.passages);
  caves.lookFrom(topDown());
  expect(seenIn(caves, tile, 0)).toEqual([]);
  expect(seenIn(caves, tile, 1)).toEqual(everyChunk);

  caves.lookFrom(isometric());
  const southOrEast = everyChunk.filter(([x, z]) => x === TILE_CHUNKS - 1 || z === TILE_CHUNKS - 1);
  expect(seenIn(caves, tile, 0)).toEqual(southOrEast);
});

test('the camera only looks into a side above the tile next to it', () => {
  const caves = new CaveCulling();
  caves.lookFrom(isometric());
  const lower = tileOf(0, 0, rock, rock), higher = tileOf(1, 0, rock, rock, rock);
  caves.add(higher, higher.passages);
  caves.add(lower, lower.passages);
  // Its east side is all behind the tile to the east, so only its south side is looked into
  expect(seenIn(caves, lower, 0)).toEqual(everyChunk.filter(([, z]) => z === TILE_CHUNKS - 1));
});

test('a tile that comes after those beside it is searched into from them', () => {
  const caves = new CaveCulling();
  caves.lookFrom(isometric());
  const east = tileOf(1, 0, open, open), west = tileOf(0, 0, tunnel, floor);
  caves.add(east, east.passages);
  caves.add(west, west.passages);
  // The tunnel's only reached from the open tile to the east, which is just as high
  expect(seenIn(caves, west, 0)).toEqual(everyChunk);
});
