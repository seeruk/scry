import { expect, test } from 'vitest';
import { GROUND } from './camera';
import { easedHeight, type Found, heightNear } from './picks';

const found: Found[] = [
  { at: [0, 0], block: { x: 10, y: 120, z: -4, surface: 120.75 } },
  { at: [200, -50], block: undefined },
];

test('the height near a point is the surface found there', () => {
  expect(heightNear(found, [0, 0])).toBe(120.75);
  expect(heightNear(found, [1, -1])).toBe(120.75);
});

test('the height where nothing was found is sea level', () => {
  expect(heightNear(found, [200, -50])).toBe(GROUND);
});

test("there's no height where nothing was picked", () => {
  expect(heightNear(found, [5, 0])).toBeUndefined();
  expect(heightNear([], [0, 0])).toBeUndefined();
});

test('an eased height starts where it was, and goes all the way in time', () => {
  expect(easedHeight(63, 120, 0)).toBe(63);
  const soon = easedHeight(63, 120, 70);
  expect(soon).toBeGreaterThan(63);
  expect(soon).toBeLessThan(120);
  expect(easedHeight(63, 120, 1000)).toBeCloseTo(120);
  expect(easedHeight(63, 120, Infinity)).toBe(120);
});
