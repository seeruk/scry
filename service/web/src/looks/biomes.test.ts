import { expect, test } from 'vitest';
import { type Biome, biomeColours } from './biomes';

const colormaps = { grass: () => 0x112233, foliage: () => 0x445566, dry_foliage: () => 0x778899 };
const plains: Biome = { temperature: 0.8, downfall: 0.4, water: '#3f76e4' };

test("a biome's own colours are used over its climate's", () => {
  expect(biomeColours(plains, colormaps))
    .toEqual({ grass: 0x112233, foliage: 0x445566, dry_foliage: 0x778899, water: 0x3f76e4 });
  expect(biomeColours({ ...plains, grass: '#aabbcc', dryFoliage: '#010203' }, colormaps))
    .toMatchObject({ grass: 0xaabbcc, foliage: 0x445566, dry_foliage: 0x010203 });
});

test("a modifier changes the grass's colour", () => {
  const grass = (grassModifier: string) => biomeColours({ ...plains, grassModifier }, colormaps).grass;
  expect(grass('swamp')).toBe(0x6a7039);
  // Halfway between 112233 and 28340a, rounding down
  expect(grass('dark_forest')).toBe(0x1c2b1e);
});
