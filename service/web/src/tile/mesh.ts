import type { BiomeColours } from '../looks/biomes';
import type { BlockLook, FluidLook, Tint } from '../looks/block-looks';
import type { Looks } from '../looks/looks';
import { type Chunk, type Message, UP } from './message';

// TILE_WIDTH is how many blocks wide a tile is, and TILE_CHUNKS is how many chunks
export const TILE_CHUNKS = 8;
export const TILE_WIDTH = TILE_CHUNKS * 16;

// FACE_WORDS is how many 32-bit numbers each face in a Mesh has:
//
// - Where its block is in the tile: 7 bits of X, 7 of Z, then its Y above LOWEST_Y.
// - 20 bits for the face's index in the looks' shapes, 4 for light from other blocks, and 4 for
//   daylight.
// - 24 bits for the colour to multiply it by, then how many blocks of water it's under.
// - For a fluid's face, the height of each corner of the fluid's top, as in a Chunk's
//   `fluidCorners`. It's 0 for every other face.
export const FACE_WORDS = 4;

// LOWEST_Y is the lowest that the game lets any world go
export const LOWEST_Y = -2048;

const WHITE = 0xffffff;
const NOT_FLUID = 0;
const NO_WATER = -Infinity;

// TilePos is where a tile is on its map, in tiles
export interface TilePos {
  x: number;
  z: number;
}

// Mesh is every face of a tile that can be seen, ready to draw
export interface Mesh {
  solid: Uint32Array;
  // translucent has those that can be seen through, which are drawn after the solid ones
  translucent: Uint32Array;
  // bottom and top are how low and high its blocks go
  bottom: number;
  top: number;
}

// buildMesh works out how to draw a tile
export function buildMesh(message: Message, pos: TilePos, looks: Looks): Mesh {
  return new MeshBuilder(message, pos, looks).build();
}

class MeshBuilder {
  private readonly solid = new Words();
  private readonly translucent = new Words();
  private readonly blocks: BlockLook[];
  private readonly biomes: BiomeColours[];

  constructor(private readonly message: Message, private readonly pos: TilePos, private readonly looks: Looks) {
    this.blocks = message.states.map(state => looks.blocks.find(state));
    this.biomes = message.biomes.map(biome => looks.biome(biome));
  }

  build(): Mesh {
    let bottom = Infinity, top = -Infinity;
    for (const chunk of this.message.chunks) {
      if (chunk.positions.length === 0) continue;
      this.addChunk(chunk);
      bottom = Math.min(bottom, this.height(chunk.positions[0]!));
      top = Math.max(top, this.height(chunk.positions.at(-1)!) + 1);
    }
    return { solid: this.solid.finish(), translucent: this.translucent.finish(), bottom, top };
  }

  private height(position: number): number {
    return (position >> 8) + this.message.minY;
  }

  private addChunk(chunk: Chunk) {
    const surface = this.waterSurface(chunk);
    for (let i = 0; i < chunk.positions.length; i++) {
      const position = chunk.positions[i]!, column = position & 0xff;
      const look = this.blocks[chunk.states[i]!]!;
      const block: PlacedBlock = {
        chunk,
        index: i,
        place: this.place(chunk, position),
        biome: this.biomes[chunk.biomes[column]!]!,
        depth: Math.min(255, Math.max(0, surface[column]! - this.height(position))),
      };
      this.addModel(block, look);
      if (look.fluid) this.addFluid(block, look.fluid, chunk.sides[i]!, chunk.fluidCorners[i]!);
      if (chunk.waterSides[i]) {
        this.addFluid(block, this.looks.blocks.water, chunk.waterSides[i]!, chunk.fluidCorners[i]!);
      }
    }
  }

  // Finds how high the top of the water is in each column. Everything below that is taken to be in
  // it, as there's no telling where the water stops.
  private waterSurface(chunk: Chunk): Float64Array {
    const surface = new Float64Array(16 * 16).fill(NO_WATER);
    for (let i = 0; i < chunk.positions.length; i++) {
      const { fluid } = this.blocks[chunk.states[i]!]!;
      const sides = fluid?.isWater ? chunk.sides[i]! : chunk.waterSides[i]!;
      // Blocks are from the bottom up, so the last one is the highest
      if (sides & UP) surface[chunk.positions[i]! & 0xff] = this.height(chunk.positions[i]!) + 1;
    }
    return surface;
  }

  private place(chunk: Chunk, position: number): number {
    const x = (chunk.x - this.pos.x * TILE_CHUNKS) * 16 + (position & 15);
    const z = (chunk.z - this.pos.z * TILE_CHUNKS) * 16 + (position >> 4 & 15);
    return (x | z << 7 | this.height(position) - LOWEST_Y << 14) >>> 0;
  }

  private addModel(block: PlacedBlock, look: BlockLook) {
    if (look.variants.length === 0) return;
    const { chunk, index, biome } = block;
    for (const face of this.pickVariant(look, chunk, chunk.positions[index]!).faces) {
      const { cull, tint } = this.looks.blocks.faces.looks[face]!;
      if (!(chunk.sides[index]! >> cull & 1)) continue;
      this.addFace(block, face, cull, tint === undefined ? WHITE : colourOf(look.tints[tint], biome), NOT_FLUID);
    }
  }

  // Chunks from older connectors don't have fluids' corners, so their tops are level, and only as
  // high as their own level if they can be seen
  private addFluid(block: PlacedBlock, fluid: FluidLook, sides: number, corners: number) {
    const colour = fluid.isWater ? block.biome.water : WHITE;
    if (corners === 0) corners = levelCorners(sides & UP ? fluid.surface : 1);
    for (let side = 0; side < fluid.faces.length; side++) {
      if (sides >> side & 1) this.addFace(block, fluid.faces[side]!, side, colour, corners);
    }
  }

  private addFace(
    { chunk, index, place, depth }: PlacedBlock, face: number, side: number, colour: number, corners: number,
  ) {
    const look = this.looks.blocks.faces.looks[face]!;
    const light = chunk.light.faced(chunk.positions[index]!, side);
    const fromBlocks = Math.max(light & 15, look.light), daylight = light >> 4;
    const words = look.translucent ? this.translucent : this.solid;
    words.add(
      place,
      (face | fromBlocks << 20 | daylight << 24) >>> 0,
      // Water's own faces are its surface, so only what's behind them is tinted by its depth
      (shaded(colour, look.shade) | (look.translucent ? 0 : depth) << 24) >>> 0,
      corners,
    );
  }

  // Picks at random, but from the block's position, so it's the same every time
  private pickVariant(look: BlockLook, chunk: Chunk, position: number) {
    const { variants, totalWeight } = look;
    if (variants.length === 1) return variants[0]!;
    const x = chunk.x * 16 + (position & 15), z = chunk.z * 16 + (position >> 4 & 15);
    let left = scramble(x, this.height(position), z) % totalWeight;
    return variants.find(variant => (left -= variant.weight) < 0)!;
  }
}

// PlacedBlock is a block of a chunk, with what all of its faces have in common
interface PlacedBlock {
  chunk: Chunk;
  index: number;
  place: number;
  biome: BiomeColours;
  depth: number;
}

// levelCorners gives every corner of a fluid's top the same height, as a fraction of a block
function levelCorners(height: number): number {
  return Math.round(height * 255) * 0x01010101 >>> 0;
}

function colourOf(tint: Tint | undefined, biome: BiomeColours): number {
  if (tint === undefined) return WHITE;
  return typeof tint === 'number' ? tint : biome[tint];
}

function shaded(colour: number, shade: number): number {
  const red = (colour >> 16) * shade, green = (colour >> 8 & 0xff) * shade, blue = (colour & 0xff) * shade;
  return Math.round(red) << 16 | Math.round(green) << 8 | Math.round(blue);
}

// scramble turns a position into a number that looks random
function scramble(x: number, y: number, z: number): number {
  let hash = Math.imul(x, 3129871) ^ Math.imul(z, 116129781) ^ y;
  hash = Math.imul(hash ^ hash >>> 15, 0x2c1b3c6d);
  hash = Math.imul(hash ^ hash >>> 12, 0x297a2d39);
  return (hash ^ hash >>> 15) >>> 0;
}

// Words is a list of faces that grows as they're added
class Words {
  private words = new Uint32Array(FACE_WORDS * 16384);
  private length = 0;

  add(first: number, second: number, third: number, fourth: number) {
    if (this.length === this.words.length) {
      const larger = new Uint32Array(this.words.length * 2);
      larger.set(this.words);
      this.words = larger;
    }
    this.words[this.length++] = first;
    this.words[this.length++] = second;
    this.words[this.length++] = third;
    this.words[this.length++] = fourth;
  }

  finish(): Uint32Array {
    return this.words.slice(0, this.length);
  }
}
