import { ASSET_PACK_FORMAT, type Blocks, type PackInfo } from './asset-pack';
import { type Atlas, drawAtlas, layOutAtlas, MISSING_TEXTURE } from './atlas';
import {
  type Biome, biomeColours, type BiomeColours, type Biomes, BIOMES_FORMAT, readColormaps, UNKNOWN_BIOME,
} from './biomes';
import { BlockLooks } from './block-looks';
import { FaceList } from './faces';
import { openZip, type Zip } from './zip';

// Looks is everything that tiles are built with
export interface Looks {
  blocks: BlockLooks;
  biome(id: string): BiomeColours;
}

// DrawnLooks is everything that the graphics chip needs to draw any tile
export interface DrawnLooks {
  // atlas has the pixels of each of its layers, as drawAtlas gives them
  atlas: Uint8Array;
  // shapes has every face, as a FaceList gives them
  shapes: Float32Array;
}

// fetchLooks gets how everything looks in a world from the service, which is all that's needed to
// build its tiles. It gives undefined if the service doesn't have the world's asset pack yet, or
// its biomes.
export async function fetchLooks(world: string): Promise<Looks | undefined> {
  const assets = await fetchAssets(world);
  if (!assets) return undefined;
  return looksOf(assets, new FaceList(atlasOf(assets.blocks).cells));
}

// fetchDrawnLooks gets how everything looks in a world from the service, and what the graphics chip
// needs to draw it. It gives undefined if the service doesn't have the world's asset pack yet, or
// its biomes.
export async function fetchDrawnLooks(world: string): Promise<{ looks: Looks; drawn: DrawnLooks } | undefined> {
  const assets = await fetchAssets(world);
  if (!assets) return undefined;
  const atlas = atlasOf(assets.blocks);
  const faces = new FaceList(atlas.cells);
  const [looks, pixels] = await Promise.all([
    looksOf(assets, faces), drawAtlas(atlas, assets.blocks.textures, assets.pack),
  ]);
  return { looks, drawn: { atlas: pixels, shapes: faces.shapes() } };
}

// Assets is what the service has that everything's drawn with
interface Assets {
  pack: Zip;
  blocks: Blocks;
  biomes: Record<string, Biome>;
}

// Gets a world's asset pack and biomes, or undefined if the service doesn't have one of them yet
async function fetchAssets(world: string): Promise<Assets | undefined> {
  const [packReply, biomesReply] = await Promise.all([
    fetch(`/worlds/${world}/asset-pack`), fetch(`/worlds/${world}/biomes`),
  ]);
  if (packReply.status === 404 || biomesReply.status === 404) return undefined;
  if (!packReply.ok || !biomesReply.ok) throw new Error("the service couldn't send what maps are drawn with");

  const { format, biomes } = await biomesReply.json() as Biomes;
  if (format !== BIOMES_FORMAT) throw new Error(`the biomes are in format ${format}`);

  const pack = openZip(await packReply.arrayBuffer());
  const info = JSON.parse(await (await pack.read('pack.json')).text()) as PackInfo;
  if (info.format !== ASSET_PACK_FORMAT) throw new Error(`the asset pack is in format ${info.format}`);

  const blocks = JSON.parse(await (await pack.read('blocks.json')).text()) as Blocks;
  return { pack, blocks, biomes };
}

// Lays out the atlas, with the missing texture after the asset pack's, as block looks expect
function atlasOf(blocks: Blocks): Atlas {
  return layOutAtlas([...blocks.textures, MISSING_TEXTURE]);
}

// Works out how everything looks, adding every face that blocks are made up of to `faces`
async function looksOf({ pack, blocks, biomes }: Assets, faces: FaceList): Promise<Looks> {
  const blockLooks = new BlockLooks(blocks, faces);
  const colormaps = await readColormaps(pack);
  const unknown = biomeColours(UNKNOWN_BIOME, colormaps);
  const colours = new Map(Object.entries(biomes).map(([id, biome]) => [id, biomeColours(biome, colormaps)]));
  return { blocks: blockLooks, biome: id => colours.get(id) ?? unknown };
}
