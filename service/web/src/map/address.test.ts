import { expect, test } from 'vitest';
import { readPlace, writePlace } from './address';
import { MAX_ZOOM, MIN_ZOOM } from './camera';

test('a place can be read back from its address', () => {
  const place = {
    world: 'season-2', map: 'nether', x: -1204, z: 88, zoom: 7.25, view: 'isometric', rotation: 200, time: 'night',
    follow: '57eaf18c-29d5-3f89-8d99-61bdb8d74279',
  } as const;
  expect(readPlace(writePlace(place))).toEqual(place);
  expect(readPlace(writePlace({ ...place, follow: undefined }))).toEqual({ ...place, follow: undefined });
  expect(readPlace(writePlace({ ...place, map: undefined }))).toEqual({ ...place, map: undefined });
  expect(readPlace(writePlace({ ...place, world: undefined }))).toEqual({ ...place, world: undefined });
  expect(readPlace(writePlace({ ...place, time: 'live' }))).toEqual({ ...place, time: 'live' });
});

test("the rotation's only in the address when it's turned from the first corner in the isometric view", () => {
  const place = { world: undefined, map: undefined, x: 0, z: 0, zoom: 6, time: 'live', follow: undefined } as const;
  expect(writePlace({ ...place, view: 'isometric', rotation: 45 })).not.toContain('rotation');
  expect(writePlace({ ...place, view: 'isometric', rotation: 135 })).toContain('rotation=135');
  expect(writePlace({ ...place, view: 'top-down', rotation: 135 })).not.toContain('rotation');
});

test('the rotation is in whole degrees, once round', () => {
  expect(readPlace('#rotation=-90').rotation).toBe(270);
  expect(readPlace('#rotation=450.4').rotation).toBe(90);
});

test("the time's only in the address when it's pinned", () => {
  const place = {
    world: undefined, map: undefined, x: 0, z: 0, zoom: 6, view: 'isometric', rotation: 45, follow: undefined,
  } as const;
  expect(writePlace({ ...place, time: 'live' })).not.toContain('time');
  expect(writePlace({ ...place, time: 'day' })).toContain('time=day');
});

test("anything that's missing or wrong is as it'd be at the start", () => {
  const start = readPlace('');
  expect(start).toEqual({
    map: undefined, x: 0, z: 0, zoom: 6, view: 'isometric', rotation: 45, time: 'live', follow: undefined,
  });
  expect(readPlace('#map=&x=abc&z=Infinity&zoom=&view=sideways&rotation=left&time=dusk&follow=')).toEqual(start);
  expect(readPlace('#z=12')).toEqual({ ...start, z: 12 });
});

test("the zoom can't be past its limits", () => {
  expect(readPlace('#zoom=0.00001').zoom).toBe(MIN_ZOOM);
  expect(readPlace('#zoom=9999').zoom).toBe(MAX_ZOOM);
});

test('a zoom that shows a lot of the map is kept exactly enough', () => {
  const place = {
    world: undefined, map: undefined, x: 0, z: 0, zoom: 0.21234, view: 'isometric', rotation: 45, time: 'live',
    follow: undefined,
  } as const;
  expect(readPlace(writePlace(place)).zoom).toBe(0.212);
});
