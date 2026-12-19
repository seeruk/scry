import { expect, test } from 'vitest';
import { areaAt, areaGrid, cellsCovered, layerColour, placeAreas } from './areas';
import type { Area, ModLayer, Rectangle } from './mod-layers';

const OVERWORLD = 'minecraft:overworld';

const area = (name: string, ...rectangles: Rectangle[]): Area => ({ dimension: OVERWORLD, name, rectangles });

const layer = (id: string, areas: Area[], colour?: string): ModLayer => ({ id, name: id, colour, areas });

test("a layer's drawn in its own colour, or else the palette's at its place", () => {
  expect(layerColour(layer('a:a', [], '#123456'), 0)).toBe('#123456');
  expect(layerColour(layer('a:a', []), 1)).not.toBe(layerColour(layer('b:b', []), 2));
});

test('only the areas in the dimension, from layers that are shown, are placed, in order', () => {
  const nether: Area = { ...area('Portal', [0, 0, 1, 1]), dimension: 'minecraft:the_nether' };
  const layers = [
    layer('a:a', [area('One', [0, 0, 1, 1]), nether]),
    layer('b:b', [area('Hidden', [0, 0, 1, 1])]),
    layer('c:c', [area('Two', [0, 0, 1, 1])]),
  ];
  const placed = placeAreas(layers, OVERWORLD, ({ id }) => id !== 'b:b');
  expect(placed.map(({ area }) => area.name)).toEqual(['One', 'Two']);
});

test('the area at a block is the last one that covers it, with both corners included', () => {
  const placed = placeAreas(
    [layer('a:a', [area('Big', [-10, -10, 10, 10])]), layer('b:b', [area('Small', [0, 0, 1, 1], [5, 5, 5, 5])])],
    OVERWORLD, () => true,
  );
  expect(areaAt(placed, -10, 10)?.area.name).toBe('Big');
  expect(areaAt(placed, 1, 1)?.area.name).toBe('Small');
  expect(areaAt(placed, 5, 5)?.area.name).toBe('Small');
  expect(areaAt(placed, 11, 0)).toBeUndefined();
});

test("a grid of blocks has each block's area, by rows from the north, with later areas over earlier ones", () => {
  const placed = placeAreas(
    [layer('a:a', [area('Big', [0, 0, 2, 2])]), layer('b:b', [area('Corner', [2, 2, 9, 9])])],
    OVERWORLD, () => true,
  );
  expect([...areaGrid(placed, { west: -1, north: -1, size: 4, scale: 1 })]).toEqual([
    0, 0, 0, 0,
    0, 1, 1, 1,
    0, 1, 1, 1,
    0, 1, 1, 2,
  ]);
});

test("a grid's cells are in an area if about half of each is", () => {
  const placed = placeAreas([layer('a:a', [area('Zone', [0, 0, 23, 15])])], OVERWORLD, () => true);
  expect([...areaGrid(placed, { west: -16, north: -16, size: 3, scale: 16 })]).toEqual([
    0, 0, 0,
    0, 1, 1,
    0, 0, 0,
  ]);
});

test('blocks always cover the cell their middle is in, so a small area is still drawn', () => {
  expect(cellsCovered(0, 15, 0, 64)).toEqual([0, 1]);
  expect(cellsCovered(40, 47, 0, 64)).toEqual([0, 1]);
  expect(cellsCovered(-8, -1, 0, 64)).toEqual([-1, 0]);
  expect(cellsCovered(0, 63, 0, 64)).toEqual([0, 1]);
  expect(cellsCovered(0, 95, 0, 64)).toEqual([0, 2]);
});
