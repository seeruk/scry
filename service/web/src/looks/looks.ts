import { ASSET_PACK_FORMAT, type Blocks, type PackInfo } from './asset-pack';
import { drawAtlas, layOutAtlas, MISSING_TEXTURE } from './atlas';
import { biomeColours, type BiomeColours, type Biomes, BIOMES_FORMAT, readColormaps, UNKNOWN_BIOME } from './biomes';
import { BlockLooks } from './block-looks';
import { FaceList } from './faces';
import { openZip } from './zip';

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

// fetchLooks gets how everything looks from the service. It gives undefined if the service doesn't
// have an asset pack yet, or the biomes.
export async function fetchLooks(): Promise<{ looks: Looks; drawn: DrawnLooks } | undefined> {
  const [packReply, biomesReply] = await Promise.all([fetch('/asset-pack'), fetch('/biomes')]);
  if (packReply.status === 404 || biomesReply.status === 404) return undefined;
  if (!packReply.ok || !biomesReply.ok) throw new Error("the service couldn't send what maps are drawn with");

  const { format, biomes } = await biomesReply.json() as Biomes;
  if (format !== BIOMES_FORMAT) throw new Error(`the biomes are in format ${format}`);

  const pack = openZip(await packReply.arrayBuffer());
  const info = JSON.parse(await (await pack.read('pack.json')).text()) as PackInfo;
  if (info.format !== ASSET_PACK_FORMAT) throw new Error(`the asset pack is in format ${info.format}`);

  const blocks = JSON.parse(await (await pack.read('blocks.json')).text()) as Blocks;
  // The missing texture's after the asset pack's, as block looks expect
  const atlas = layOutAtlas([...blocks.textures, MISSING_TEXTURE]);
  const faces = new FaceList(atlas.cells);
  const blockLooks = new BlockLooks(blocks, faces);
  const [pixels, colormaps] = await Promise.all([drawAtlas(atlas, blocks.textures, pack), readColormaps(pack)]);

  const unknown = biomeColours(UNKNOWN_BIOME, colormaps);
  const colours = new Map(Object.entries(biomes).map(([id, biome]) => [id, biomeColours(biome, colormaps)]));
  return {
    looks: { blocks: blockLooks, biome: id => colours.get(id) ?? unknown },
    drawn: { atlas: pixels, shapes: faces.shapes() },
  };
}
