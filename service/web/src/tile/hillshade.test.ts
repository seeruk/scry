import { expect, test } from 'vitest';
import { hillshade, NOTHING } from './hillshade';

// heightsOf gives a square 3 columns wide, from rows of heights from north to south
function heightsOf(...rows: number[][]): Float64Array {
  return Float64Array.from(rows.flat());
}

test('level ground keeps its colour, and columns with nothing in them are left as they are', () => {
  const shades = hillshade(heightsOf([64, 64, 64], [64, 64, NOTHING], [64, 64, 64]), 3);
  expect([...shades]).toEqual(Array(9).fill(1));
});

test('ground that faces the sun in the north-west is lighter, and ground that faces away is darker', () => {
  // Going up to the south, it faces north
  const towards = hillshade(heightsOf([60, 60, 60], [61, 61, 61], [62, 62, 62]), 3);
  const away = hillshade(heightsOf([62, 62, 62], [61, 61, 61], [60, 60, 60]), 3);
  expect(towards[4]).toBeGreaterThan(1);
  expect(away[4]).toBeLessThan(1);
});

test('at its edges, the slope only comes from the columns inside', () => {
  const shades = hillshade(heightsOf([60, 60, 60], [61, 61, 61], [62, 62, 62]), 3);
  expect(shades[1]).toBeCloseTo(shades[4]!);
  expect(shades[7]).toBeCloseTo(shades[4]!);
});
