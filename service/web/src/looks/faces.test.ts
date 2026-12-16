import { expect, test } from 'vitest';
import { type Corner, SIDES } from './asset-pack';
import { ASKEW, cubeFaces, FACE_TEXELS, FaceList, FLUID_INSET, fluidFaces } from './faces';

const outwards: Corner[] = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]];

// facing gives which way a face points, from its corners going anticlockwise
function facing([a, b, c]: Corner[]): number[] {
  const u = b!.map((n, i) => n - a![i]!), v = c!.map((n, i) => n - a![i]!);
  return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
    .map(n => Math.sign(n) + 0);
}

test("a fluid's faces point outwards, as they're only drawn from the front", () => {
  expect(fluidFaces(0, 0).map(face => facing(face.corners))).toEqual(outwards);
});

test("a fluid's faces are just inside their sides, so a block in the fluid is drawn in front", () => {
  fluidFaces(0, 0).forEach(({ corners }, side) => {
    const axis = outwards[side]!.findIndex(n => n !== 0);
    const inside = outwards[side]![axis]! < 0 ? FLUID_INSET : 1 - FLUID_INSET;
    expect(corners.map(corner => corner[axis])).toEqual([inside, inside, inside, inside]);
  });
});

test("a fluid's faces reach the edges of its block, so there are no gaps between blocks of fluid", () => {
  fluidFaces(0, 0).forEach(({ corners }, side) => {
    const axis = outwards[side]!.findIndex(n => n !== 0);
    const others = corners.flatMap(corner => corner.filter((_, i) => i !== axis));
    expect(new Set(others)).toEqual(new Set([0, 1]));
  });
});

// The shader moves the corners at the top to the fluid's height there
test("a fluid's sides go down from their first corner to their second", () => {
  const [, top, ...sides] = fluidFaces(0, 0);
  expect(top!.corners.every(([, y]) => y > 0.5)).toBe(true);
  for (const { corners } of sides) expect([corners[0]![1]! > 0.5, corners[1]![1]! < 0.5]).toEqual([true, true]);
});

test('a face without a side is shaded by its angle, and knows how much it faces up', () => {
  const faces = new FaceList([{ layer: 0, x: 0, y: 0, size: 16 }]);
  for (const face of cubeFaces(0)) faces.add({ ...face, shade: undefined, cull: undefined });
  const slope: Corner[] = [[0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 0]];
  faces.add({ corners: slope, uvs: [[0, 0], [0, 1], [1, 1], [1, 0]], texture: 0, layer: 'solid' });

  expect(lastTexels(faces).map(([shade]) => shade)).toEqual([0.5, 1, 0.8, 0.8, 0.6, 0.6, 0.9].map(Math.fround));
  expect(faces.looks.map(look => look.upward)).toEqual([0, 1, 0, 0, 0, 0, 0.5]);
  expect(faces.looks.map(look => look.smoothing?.side)).toEqual([0, 1, 2, 3, 4, 5, undefined]);
  expect(faces.looks.slice(0, SIDES.length).every(look => look.cull === 6)).toBe(true);
});

test("a fluid's faces are marked as a fluid's", () => {
  const faces = new FaceList([{ layer: 0, x: 0, y: 0, size: 16 }]);
  const [, top] = cubeFaces(0);
  faces.add(top!);
  faces.add(top!, true);
  expect(lastTexels(faces).map(([, isFluid]) => isFluid)).toEqual([0, 1]);
  expect(faces.looks.map(look => look.isFluid)).toEqual([false, true]);
});

test('a face knows which side it points the same way as, if any', () => {
  const faces = new FaceList([{ layer: 0, x: 0, y: 0, size: 16 }]);
  for (const face of cubeFaces(0)) faces.add(face);
  const slope: Corner[] = [[0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 0]];
  faces.add({ corners: slope, uvs: [[0, 0], [0, 1], [1, 1], [1, 0]], texture: 0, layer: 'solid' });
  expect(faces.looks.map(look => look.facing)).toEqual([0, 1, 2, 3, 4, 5, ASKEW]);
});

test('only faces with ambient occlusion have their light smoothed, as in the game', () => {
  const faces = new FaceList([{ layer: 0, x: 0, y: 0, size: 16 }]);
  const [, top] = cubeFaces(0);
  faces.add(top!);
  faces.add({ ...top!, ambientOcclusion: true });
  faces.add({ ...top!, ambientOcclusion: false });
  expect(faces.looks.map(look => look.smoothing?.side)).toEqual([1, 1, undefined]);
});

// lastTexels gives the last 4 numbers of each face's shapes
function lastTexels(faces: FaceList): number[][] {
  const shapes = faces.shapes();
  const end = (face: number) => (face + 1) * FACE_TEXELS * 4;
  return faces.looks.map((_, face) => Array.from(shapes.subarray(end(face) - 4, end(face))));
}
