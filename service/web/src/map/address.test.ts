import { expect, test } from 'vitest';
import { readPlace, writePlace } from './address';

test('a place can be read back from its address', () => {
  const place = { x: -1204, z: 88, zoom: 7.25, view: 'top-down' } as const;
  expect(readPlace(writePlace(place))).toEqual(place);
});

test("anything that's missing or wrong is as it'd be at the start", () => {
  const start = readPlace('');
  expect(start).toEqual({ x: 0, z: 0, zoom: 6, view: 'isometric' });
  expect(readPlace('#x=abc&z=Infinity&zoom=&view=sideways')).toEqual(start);
  expect(readPlace('#z=12')).toEqual({ ...start, z: 12 });
});

test("the zoom can't be past its limits", () => {
  expect(readPlace('#zoom=0.001').zoom).toBe(2.5);
  expect(readPlace('#zoom=9999').zoom).toBe(48);
});
