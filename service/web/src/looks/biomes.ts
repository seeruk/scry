import { readImage, type Zip } from './zip';

// BIOMES_FORMAT is the version of biomes.json that the page knows
export const BIOMES_FORMAT = 1;

// BiomeTint is a tint that depends on the biome
export type BiomeTint = 'grass' | 'foliage' | 'dry_foliage' | 'water';

// BiomeColours has the colour of each tint in a biome, as 0xRRGGBB
export type BiomeColours = Record<BiomeTint, number>;

// Biome is how a biome looks, as docs/asset-pack.md describes
export interface Biome {
  temperature: number;
  downfall: number;
  water: string;
  grass?: string;
  foliage?: string;
  dryFoliage?: string;
  grassModifier?: string;
}

export interface Biomes {
  format: number;
  biomes: Record<string, Biome>;
}

// Colormap gives the colour for a climate
export type Colormap = (temperature: number, downfall: number) => number;
export type Colormaps = Record<Exclude<BiomeTint, 'water'>, Colormap>;

// UNKNOWN_BIOME stands in for any that the service has no looks for. It's the same as plains.
export const UNKNOWN_BIOME: Biome = { temperature: 0.8, downfall: 0.4, water: '#3f76e4' };

export async function readColormaps(pack: Zip): Promise<Colormaps> {
  const [grass, foliage, dryFoliage] = await Promise.all(
    ['grass', 'foliage', 'dry_foliage'].map(name => readColormap(pack, `colormaps/${name}.png`)));
  return { grass: grass!, foliage: foliage!, dry_foliage: dryFoliage! };
}

async function readColormap(pack: Zip, name: string): Promise<Colormap> {
  const image = await readImage(pack, name);
  const context = new OffscreenCanvas(256, 256).getContext('2d')!;
  context.drawImage(image, 0, 0, 256, 256);
  const { data } = context.getImageData(0, 0, 256, 256);
  return (temperature, downfall) => {
    const t = Math.min(1, Math.max(0, temperature));
    const d = Math.min(1, Math.max(0, downfall)) * t;
    const i = (Math.floor((1 - d) * 255) * 256 + Math.floor((1 - t) * 255)) * 4;
    return data[i]! << 16 | data[i + 1]! << 8 | data[i + 2]!;
  };
}

// biomeColours works out a biome's colours. A swamp's patches of darker grass are left out.
export function biomeColours(biome: Biome, colormaps: Colormaps): BiomeColours {
  const { temperature, downfall } = biome;
  const own = (colour: string | undefined, tint: keyof Colormaps) =>
    colour ? parseColour(colour) : colormaps[tint](temperature, downfall);
  return {
    grass: modifyGrass(own(biome.grass, 'grass'), biome.grassModifier),
    foliage: own(biome.foliage, 'foliage'),
    dry_foliage: own(biome.dryFoliage, 'dry_foliage'),
    water: parseColour(biome.water),
  };
}

function modifyGrass(colour: number, modifier: string | undefined): number {
  switch (modifier) {
    // The average of the two, without each part's lowest bit, so that none runs into the next
    case 'dark_forest': return (colour & 0xfefefe) + 0x28340a >> 1;
    case 'swamp': return 0x6a7039;
    default: return colour;
  }
}

// parseColour reads a colour like `#3f76e4`
export function parseColour(colour: string): number {
  return Number.parseInt(colour.slice(1), 16);
}
