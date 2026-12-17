import { expect, test } from 'vitest';
import { type MapDetails, samePlace } from './maps';

const map = (dimension: string, scale = 1): MapDetails => ({
  id: dimension, name: dimension, dimension, kind: 'surface', scale, lighting: { block_light_colour: '#ffd88c' },
});
const overworld = map('minecraft:overworld'), nether = map('minecraft:the_nether', 8), end = map('minecraft:the_end');

test('the same place is scaled between dimensions, as the game links them', () => {
  expect(samePlace(overworld, nether, 800, -80)).toEqual({ x: 100, z: -10 });
  expect(samePlace(nether, overworld, 100, -10)).toEqual({ x: 800, z: -80 });
  expect(samePlace(overworld, map('minecraft:overworld'), 800, -80)).toEqual({ x: 800, z: -80 });
});

test("the End isn't linked to other dimensions by place, only to maps of itself", () => {
  expect(samePlace(overworld, end, 800, -80)).toBeUndefined();
  expect(samePlace(end, nether, 800, -80)).toBeUndefined();
  expect(samePlace(end, map('minecraft:the_end'), 800, -80)).toEqual({ x: 800, z: -80 });
});
