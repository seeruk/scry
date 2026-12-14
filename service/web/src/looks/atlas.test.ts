import { expect, test } from 'vitest';
import { type Cell, LAYER_SIZE, layOutAtlas } from './atlas';

const square = (size: number) => ({ width: size, height: size });

function overlaps(a: Cell, b: Cell): boolean {
  return a.layer === b.layer && a.x < b.x + b.size && b.x < a.x + a.size && a.y < b.y + b.size && b.y < a.y + a.size;
}

test('cells of every size fit together without overlapping', () => {
  const textures = [16, 64, 16, 256, 32, 16, 512, 16, 64, 1024, 16].map(square);
  const { cells, layers } = layOutAtlas(textures);
  expect(cells.map(cell => cell.size)).toEqual(textures.map(texture => texture.width));
  for (const [i, cell] of cells.entries()) {
    expect(cell.x + cell.size).toBeLessThanOrEqual(LAYER_SIZE);
    expect(cell.y + cell.size).toBeLessThanOrEqual(LAYER_SIZE);
    expect(cell.layer).toBeLessThan(layers);
    // Otherwise it'd be mixed with the ones around it when the atlas is shrunk
    expect([cell.x % cell.size, cell.y % cell.size]).toEqual([0, 0]);
    for (const other of cells.slice(i + 1)) expect(overlaps(cell, other)).toBe(false);
  }
});

test('odd sizes are given a cell of the next size up', () => {
  const { cells } = layOutAtlas([{ width: 64, height: 32 }, square(8), square(24)]);
  expect(cells.map(cell => cell.size)).toEqual([64, 16, 32]);
});

test('the biggest textures are shrunk if there are too many for the atlas', () => {
  const { cells, layers } = layOutAtlas([...new Array(1300).fill(square(512)), square(16)]);
  expect(layers).toBeLessThanOrEqual(16);
  expect(cells[0]!.size).toBeLessThan(512);
  expect(cells.at(-1)!.size).toBe(16);
});
