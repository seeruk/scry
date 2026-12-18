import { expect, test } from 'vitest';
import { byPlace, dyeColour } from './banners';
import type { MapDetails } from './maps';
import type { WorldDetails } from './worlds';

const map = (id: string, dimension: string): MapDetails =>
  ({ id, name: id, dimension, kind: 'surface', scale: 1, lighting: { block_light_colour: '#ffd88c' } });

const world: WorldDetails = {
  id: 'one', name: 'One', archived: false, dimensions: [],
  maps: [
    map('overworld', 'minecraft:overworld'), map('caves', 'minecraft:overworld'), map('nether', 'minecraft:the_nether'),
  ],
};

const listed = (map: string, x: number, name: string) => ({ map, x, y: 64, z: 0, colour: 'red', name });

test('a banner on several maps of its dimension is listed once, with each of its maps', () => {
  const banners = byPlace(world, [listed('overworld', 1, 'Home'), listed('caves', 1, 'Home')]);
  expect(banners).toHaveLength(1);
  expect(banners[0]?.maps).toEqual(['overworld', 'caves']);
});

test("banners in the same place in different dimensions aren't the same banner", () => {
  expect(byPlace(world, [listed('overworld', 1, 'Home'), listed('nether', 1, 'Portal')])).toHaveLength(2);
});

test("banners are sorted by name, and those on maps that aren't listed are left out", () => {
  const banners = byPlace(world, [
    listed('overworld', 1, 'mine'), listed('overworld', 2, 'Farm'), listed('end', 3, 'X'),
  ]);
  expect(banners.map(({ name }) => name)).toEqual(['Farm', 'mine']);
});

test("a dye that isn't one of the game's is white", () => {
  expect(dyeColour('red')).toBe('#b02e26');
  expect(dyeColour('chartreuse')).toBe(dyeColour('white'));
});
