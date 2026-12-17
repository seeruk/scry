import type { Message } from './message';
import { sectionOf, TILE_CHUNKS, type TilePos } from './mesh';

// A side's byte in a section's passages when open spaces join it to every side
const JOINED_TO_ALL = 0b111111;

// tilePassages gives which sides of each of a tile's sections open spaces join, from its chunks'
// passages, up to `layers` sections high. It gives 6 bytes for each section, in the order
// `sectionOf` numbers them, then in the order of SIDES. Each has a bit for each side, in the same
// order, that open spaces join to that side.
//
// Chunks that haven't been explored are open from every side to every other, and so is every
// section above the ones a chunk has passages for, as they're the sky.
export function tilePassages(message: Message, pos: TilePos, layers: number): Uint8Array {
  const passages = new Uint8Array(layers * TILE_CHUNKS * TILE_CHUNKS * 6).fill(JOINED_TO_ALL);
  for (const chunk of message.chunks) {
    const x = chunk.x - pos.x * TILE_CHUNKS, z = chunk.z - pos.z * TILE_CHUNKS;
    const chunkLayers = Math.min(layers, chunk.passages.length / 6);
    for (let layer = 0; layer < chunkLayers; layer++) {
      passages.set(chunk.passages.subarray(layer * 6, layer * 6 + 6), sectionOf(x, layer, z) * 6);
    }
  }
  return passages;
}
