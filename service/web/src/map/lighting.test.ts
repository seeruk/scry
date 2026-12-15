import { expect, test } from 'vitest';
import { type Day, lightAt, mixLight, pinnedTicks } from './lighting';

// A day of 400 ticks, in full daylight for its first half, and at its weakest at night
const day: Day = {
  clock: 'minecraft:overworld',
  ticks: 400,
  strengths: [1, 1, 0.5, 0],
  colours: ['#ffffff', '#ffffff', '#ffffff', '#0000ff'],
};

test('only a map with a day has a sky, which fades in and out with the rest of the light between maps', () => {
  const sky = lightAt({ block_light_colour: '#ffffff', day }, 0), none = lightAt(undefined, 0);
  expect([sky.sky, none.sky]).toEqual([1, 0]);
  expect(mixLight(none, sky, 0.25).sky).toBe(0.25);
});

test("a map with no day is in full daylight, in the game's colour of light from blocks if it isn't listed", () => {
  expect(lightAt(undefined, 123)).toEqual({ daylight: [1, 1, 1], blockLight: [1, 0xd8 / 255, 0x8c / 255], sky: 0 });
  expect(lightAt({ block_light_colour: '#ff0000' }, 123).blockLight).toEqual([1, 0, 0]);
});

test('daylight is part of the way between the samples on either side, going round to the next day', () => {
  const lighting = { block_light_colour: '#ffffff', day };
  const daylight = (ticks: number) => lightAt(lighting, ticks).daylight;
  const isBetween = (ticks: number, from: number, to: number) => daylight(ticks).every((value, i) =>
    value > Math.min(daylight(from)[i]!, daylight(to)[i]!) && value < Math.max(daylight(from)[i]!, daylight(to)[i]!));

  expect(daylight(0)).toEqual([1, 1, 1]);
  expect(isBetween(250, 200, 300)).toBe(true);
  expect(isBetween(350, 300, 400)).toBe(true);
  expect(daylight(300 + 400 * 3)).toEqual(daylight(300));
  expect(daylight(300 - 400 * 3)).toEqual(daylight(300));
});

test("daylight's never too dark to see by", () => {
  const night = lightAt({ block_light_colour: '#ffffff', day }, 300).daylight;
  expect(Math.min(...night)).toBeGreaterThan(0.25);
});

test('pinned times are the middle of the longest times at the strongest and weakest daylight', () => {
  expect(pinnedTicks(day, 'day')).toBe(50);
  expect(pinnedTicks(day, 'night')).toBe(300);
  // The night goes past the end of the day
  expect(pinnedTicks({ ...day, strengths: [0, 1, 1, 0] }, 'night')).toBe(350);
});
