import { expect, test } from 'vitest';
import { readPlace, writePlace } from './address';
import { MAX_ZOOM, MIN_ZOOM } from './camera';

test('a place can be read back from its address', () => {
  const place = { map: 'nether', x: -1204, z: 88, zoom: 7.25, view: 'top-down', time: 'night' } as const;
  expect(readPlace(writePlace(place))).toEqual(place);
  expect(readPlace(writePlace({ ...place, map: undefined }))).toEqual({ ...place, map: undefined });
  expect(readPlace(writePlace({ ...place, time: 'live' }))).toEqual({ ...place, time: 'live' });
});

test("the time's only in the address when it's pinned", () => {
  const place = { map: undefined, x: 0, z: 0, zoom: 6, view: 'isometric' } as const;
  expect(writePlace({ ...place, time: 'live' })).not.toContain('time');
  expect(writePlace({ ...place, time: 'day' })).toContain('time=day');
});

test("anything that's missing or wrong is as it'd be at the start", () => {
  const start = readPlace('');
  expect(start).toEqual({ map: undefined, x: 0, z: 0, zoom: 6, view: 'isometric', time: 'live' });
  expect(readPlace('#map=&x=abc&z=Infinity&zoom=&view=sideways&time=dusk')).toEqual(start);
  expect(readPlace('#z=12')).toEqual({ ...start, z: 12 });
});

test("the zoom can't be past its limits", () => {
  expect(readPlace('#zoom=0.00001').zoom).toBe(MIN_ZOOM);
  expect(readPlace('#zoom=9999').zoom).toBe(MAX_ZOOM);
});

test('a zoom that shows a lot of the map is kept exactly enough', () => {
  const place = { map: undefined, x: 0, z: 0, zoom: 0.001234, view: 'isometric', time: 'live' } as const;
  expect(readPlace(writePlace(place)).zoom).toBe(0.00123);
});
