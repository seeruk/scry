import { expect, test } from 'vitest';
import { type Corner, SIDES } from './asset-pack';
import { FaceList, FLUID_INSET, fluidFaces } from './faces';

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

test("a fluid's faces are just inside its block, so a block in the fluid is drawn in front", () => {
  const corners = fluidFaces(0, 0).flatMap(face => face.corners).flat();
  expect(Math.min(...corners)).toBe(FLUID_INSET);
  expect(Math.max(...corners)).toBe(1 - FLUID_INSET);
});

// The shader moves the corners at the top to the fluid's height there
test("a fluid's sides go down from their first corner to their second", () => {
  const [, top, ...sides] = fluidFaces(0, 0);
  expect(top!.corners.every(([, y]) => y > 0.5)).toBe(true);
  for (const { corners } of sides) expect([corners[0]![1]! > 0.5, corners[1]![1]! < 0.5]).toEqual([true, true]);
});

test('a face without a side is shaded by its angle', () => {
  const faces = new FaceList([{ layer: 0, x: 0, y: 0, size: 16 }]);
  for (const face of fluidFaces(0, 0)) faces.add({ ...face, shade: undefined, layer: 'solid' });
  const slope: Corner[] = [[0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 0]];
  faces.add({ corners: slope, uvs: [[0, 0], [0, 1], [1, 1], [1, 0]], texture: 0, layer: 'solid' });

  expect(faces.looks.map(look => look.shade)).toEqual([0.5, 1, 0.8, 0.8, 0.6, 0.6, 0.9]);
  expect(faces.looks.slice(0, SIDES.length).every(look => look.cull === 6)).toBe(true);
});
