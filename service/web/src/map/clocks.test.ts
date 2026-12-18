import { expect, test } from 'vitest';
import { Clocks, dayTimeOf } from './clocks';

test("a clock goes on from its time at its own pace, and one that isn't known has no time", () => {
  const clocks = new Clocks();
  clocks.set([{ id: 'minecraft:overworld', ticks: 1000, ticks_per_second: 20 }], 5000);
  expect(clocks.ticks('minecraft:overworld', 8000)).toBe(1060);
  expect(clocks.ticks('minecraft:the_end', 8000)).toBeUndefined();
});

test("a clock's stopped if it isn't going, and one that isn't known isn't", () => {
  const clocks = new Clocks();
  clocks.set([{ id: 'minecraft:overworld', ticks: 1000, ticks_per_second: 0 }], 0);
  expect(clocks.isStopped('minecraft:overworld')).toBe(true);
  expect(clocks.isStopped('minecraft:the_end')).toBe(false);
});

test('days start at 6:00, and are counted from day 0', () => {
  expect(dayTimeOf(0, 24000)).toEqual({ day: 0, hours: 6, minutes: 0 });
  expect(dayTimeOf(18000, 24000)).toEqual({ day: 0, hours: 0, minutes: 0 });
  expect(dayTimeOf(213 * 24000 + 12667, 24000)).toEqual({ day: 213, hours: 18, minutes: 40 });
  // A day of another length is split up the same way
  expect(dayTimeOf(1500, 2000)).toEqual({ day: 0, hours: 0, minutes: 0 });
});
