import { expect, test } from 'vitest';
import { Clocks } from './clocks';

test("a clock goes on from its time at its own pace, and one that isn't known has no time", () => {
  const clocks = new Clocks();
  clocks.set([{ id: 'minecraft:overworld', ticks: 1000, ticks_per_second: 20 }], 5000);
  expect(clocks.ticks('minecraft:overworld', 8000)).toBe(1060);
  expect(clocks.ticks('minecraft:the_end', 8000)).toBeUndefined();
});
