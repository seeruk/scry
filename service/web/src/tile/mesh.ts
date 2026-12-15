import type { BiomeColours } from '../looks/biomes';
import type { BlockLook, FluidLook, Tint } from '../looks/block-looks';
import { type FaceLook, SIDE_STEPS } from '../looks/faces';
import type { Looks } from '../looks/looks';
import { DARKEST, hillshade, NOTHING } from './hillshade';
import { type Chunk, DOWN, type Message, UP } from './message';

// TILE_WIDTH is how many blocks wide a tile is, and TILE_CHUNKS is how many chunks
export const TILE_CHUNKS = 8;
export const TILE_WIDTH = TILE_CHUNKS * 16;

// FACE_WORDS is how many 32-bit numbers each face in a Mesh has:
//
// - Where its block is in the tile: 7 bits of X, 7 of Z, and 12 of its Y above LOWEST_Y. Then 6
//   bits for how hillshaded it is, in HILLSHADE_STEPs from LEVEL_HILLSHADE.
// - 20 bits for the face's index in the looks' shapes, then 2 bits for each of its corners, in the
//   order of the shape's, for how many of the blocks around it are in the way of light.
// - 24 bits for the colour to multiply it by, then how many blocks of water it's under.
// - For a fluid's face, the height of each corner of the fluid's top, as in a Chunk's
//   `fluidCorners`. It's 0 for every other face.
// - The light at each of its corners, a byte each, from the lowest. Each has daylight in its
//   higher 4 bits, and light from other blocks in its lower 4.
export const FACE_WORDS = 5;

// LOWEST_Y is the lowest that the game lets any world go
export const LOWEST_Y = -2048;

// HILLSHADE_STEP is how much lighter or darker each step of a face's hillshade makes it, and
// LEVEL_HILLSHADE is the step for level ground, which makes it neither
export const HILLSHADE_STEP = 1 / 64;
export const LEVEL_HILLSHADE = Math.ceil((1 - DARKEST) / HILLSHADE_STEP);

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

// MeshOptions is how a tile's drawn, from the visitor's settings and the page's address
export interface MeshOptions {
  // smoothLighting blends light across faces, and darkens their corners where blocks meet
  smoothLighting: boolean;
  // showMissing draws blocks that the asset pack doesn't have as cubes, with the missing texture
  showMissing: boolean;
}

// buildMesh works out how to draw a tile
export function buildMesh(message: Message, pos: TilePos, looks: Looks, options: MeshOptions): Mesh {
  return new MeshBuilder(message, pos, looks, options).build();
}

class MeshBuilder {
  private readonly solid = new Words();
  private readonly translucent = new Words();
  private readonly blocks: BlockLook[];
  private readonly biomes: BiomeColours[];
  // surfaces has the Y of the block that each column's height is from, if it has any blocks
  private readonly surfaces: Float64Array;
  private readonly hillshades: Float32Array;
  // fullBlocks has the place in the tile of each visible full block, as `spaceKey` gives it
  private readonly fullBlocks = new Set<number>();

  constructor(
    private readonly message: Message,
    private readonly pos: TilePos,
    private readonly looks: Looks,
    private readonly options: MeshOptions,
  ) {
    this.blocks = message.states.map(state => this.lookOf(state));
    this.biomes = message.biomes.map(biome => looks.biome(biome));
    const { surfaces, heights } = this.findSurfaces();
    this.surfaces = surfaces;
    this.hillshades = hillshade(heights, TILE_WIDTH);
    this.findFullBlocks();
  }

  // Finds a state's look, which is the missing cube if it's shown for states without one
  private lookOf(state: string): BlockLook {
    const look = this.looks.blocks.find(state);
    if (!look.isMissing || !this.options.showMissing) return look;
    return { ...look, variants: [this.looks.blocks.missing], totalWeight: 1, isFullBlock: true, top: look.top ?? 1 };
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

  // Finds each column's height as its relief's is worked out: the top of its highest block that has
  // one, rounded to a whole block, or the bottom of its lowest if none does. It gives the Y of the
  // block that each height is from too.
  private findSurfaces(): { surfaces: Float64Array; heights: Float64Array } {
    const surfaces = new Float64Array(TILE_WIDTH * TILE_WIDTH).fill(NOTHING);
    const heights = new Float64Array(TILE_WIDTH * TILE_WIDTH).fill(NOTHING);
    const found = new Uint8Array(TILE_WIDTH * TILE_WIDTH);
    for (const chunk of this.message.chunks) {
      // Blocks are from the bottom up, so they're taken from the last
      for (let i = chunk.positions.length - 1; i >= 0; i--) {
        const column = this.columnOf(chunk, chunk.positions[i]!), y = this.height(chunk.positions[i]!);
        if (found[column]) continue;
        const { top } = this.blocks[chunk.states[i]!]!;
        surfaces[column] = y;
        heights[column] = top === undefined ? y : roundAwayFromZero(y + top);
        if (top !== undefined) found[column] = 1;
      }
    }
    return { surfaces, heights };
  }

  // Finds where the tile's visible full blocks are, which are what's in the way of light
  private findFullBlocks() {
    for (const chunk of this.message.chunks) {
      for (let i = 0; i < chunk.positions.length; i++) {
        if (!this.blocks[chunk.states[i]!]!.isFullBlock) continue;
        const position = chunk.positions[i]!, column = this.columnOf(chunk, position);
        this.fullBlocks.add(spaceKey(column % TILE_WIDTH, this.height(position), Math.floor(column / TILE_WIDTH)));
      }
    }
  }

  // Finds where a block's column is in the tile, from north to south, then from west to east
  private columnOf(chunk: Chunk, position: number): number {
    const x = (chunk.x - this.pos.x * TILE_CHUNKS) * 16 + (position & 15);
    const z = (chunk.z - this.pos.z * TILE_CHUNKS) * 16 + (position >> 4 & 15);
    return z * TILE_WIDTH + x;
  }

  private addChunk(chunk: Chunk) {
    const depths = this.waterDepths(chunk);
    for (let i = 0; i < chunk.positions.length; i++) {
      const position = chunk.positions[i]!, column = position & 0xff, inTile = this.columnOf(chunk, position);
      const look = this.blocks[chunk.states[i]!]!;
      const block: PlacedBlock = {
        chunk,
        index: i,
        place: this.place(chunk, position),
        biome: this.biomes[chunk.biomes[column]!]!,
        depth: depths[i]!,
        // Only the top of the column is hillshaded, as its relief is
        hillshade: this.height(position) >= this.surfaces[inTile]! ? this.hillshades[inTile]! : 1,
      };
      this.addModel(block, look);
      if (look.fluid) this.addFluid(block, look.fluid, chunk.sides[i]!, chunk.fluidCorners[i]!);
      if (chunk.waterSides[i]) {
        this.addFluid(block, this.looks.blocks.water, chunk.waterSides[i]!, chunk.fluidCorners[i]!);
      }
    }
  }

  // Finds how many blocks under the top of its water each block is. Each column's water goes down
  // from where its top can be seen, to where its bottom can, or to the first block with no water in
  // it, which is the last that's under it. Hidden water isn't sent, so there's no telling where it
  // stops in between.
  private waterDepths(chunk: Chunk): Uint8Array {
    const depths = new Uint8Array(chunk.positions.length);
    const surfaces = new Float64Array(16 * 16).fill(NO_WATER);
    // Blocks are from the bottom up, so they're taken from the last
    for (let i = chunk.positions.length - 1; i >= 0; i--) {
      const position = chunk.positions[i]!, column = position & 0xff, height = this.height(position);
      const { fluid, hasWater } = this.blocks[chunk.states[i]!]!;
      const sides = fluid?.isWater ? chunk.sides[i]! : chunk.waterSides[i]!;
      if (sides & UP) surfaces[column] = height + 1;
      depths[i] = Math.min(255, Math.max(0, surfaces[column]! - height));
      if (!hasWater || sides & DOWN) surfaces[column] = NO_WATER;
    }
    return depths;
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
    { chunk, index, place, depth, hillshade }: PlacedBlock, face: number, side: number, colour: number,
    corners: number,
  ) {
    const look = this.looks.blocks.faces.looks[face]!;
    // Faces are only hillshaded as much as they face up
    const steps = Math.round((hillshade - 1) * look.upward / HILLSHADE_STEP) + LEVEL_HILLSHADE;
    const position = chunk.positions[index]!;
    const lit = this.options.smoothLighting && look.smoothing
      ? this.smoothLight(chunk, position, look)
      : flatLight(chunk.light.faced(position, side), look);
    const words = look.translucent ? this.translucent : this.solid;
    words.add(
      (place | steps << 26) >>> 0,
      (face | lit.blocked << 20) >>> 0,
      // Water's own faces are its surface, so only what's behind them is tinted by its depth
      (shaded(colour, look.shade) | (look.translucent ? 0 : depth) << 24) >>> 0,
      corners,
      lit.light,
    );
  }

  // Gives each corner of a face the average light of the open spaces that meet there, in front of
  // it, as the game's smooth lighting does. Spaces with full blocks in them are in the way of the
  // light. Any others that no visible side faces can't be told, so they're left out.
  private smoothLight(chunk: Chunk, position: number, look: FaceLook): CornerLight {
    const { side, onSide, corners } = look.smoothing!;
    const [frontX, frontY, frontZ] = onSide ? SIDE_STEPS[side]! : [0, 0, 0];
    const front = chunk.light.near(position, frontX, frontY, frontZ);
    if (front === undefined) return flatLight(chunk.light.faced(position, side), look);

    const column = this.columnOf(chunk, position), y = this.height(position);
    const x = column % TILE_WIDTH, z = Math.floor(column / TILE_WIDTH);
    const near = ([stepX, stepY, stepZ]: Step): Space => {
      const nearX = x + frontX + stepX, nearY = y + frontY + stepY, nearZ = z + frontZ + stepZ;
      const inTile = nearX >= 0 && nearX < TILE_WIDTH && nearZ >= 0 && nearZ < TILE_WIDTH;
      if (inTile && this.fullBlocks.has(spaceKey(nearX, nearY, nearZ))) return IN_BLOCK;
      return chunk.light.near(position, frontX + stepX, frontY + stepY, frontZ + stepZ);
    };
    let light = 0, blocked = 0;
    corners.forEach((corner, i) => {
      const lit = lightAtCorner(front, corner, near);
      light |= withOwnLight(lit.light, look) << i * 8;
      blocked |= lit.blocked << i * 2;
    });
    return { light: light >>> 0, blocked };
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
  // hillshade is how much lighter or darker its faces that point up are
  hillshade: number;
}

// CornerLight is the light at a face's corners, and how many blocks are in the way of it at each,
// as they're written in a Mesh's face
interface CornerLight {
  light: number;
  blocked: number;
}

// flatLight gives each corner of a face the same light, from the space it faces
function flatLight(light: number, look: FaceLook): CornerLight {
  return { light: withOwnLight(light, look) * 0x01010101 >>> 0, blocked: 0 };
}

// Step is a way to go from one space to another, as X, Y, and Z
type Step = readonly [number, number, number];

// Space is the light in a space, IN_BLOCK if it's in a block, or undefined if it can't be told
type Space = number | typeof IN_BLOCK | undefined;
const IN_BLOCK = 'in block';

// lightAtCorner gives the average light of the space in front of a face and the open spaces next to
// it at one of its corners, and how many blocks there are in the way
function lightAtCorner(front: number, [x, y, z]: Step, near: (step: Step) => Space): CornerLight {
  let daylight = front >> 4, fromBlocks = front & 15, open = 1, blocked = 0;
  const add = (space: Space) => {
    if (space === IN_BLOCK) blocked++;
    if (typeof space !== 'number') return;
    daylight += space >> 4;
    fromBlocks += space & 15;
    open++;
  };

  // The spaces along each edge that meets at the corner, then the one in the corner between them
  const edges = ([[x, 0, 0], [0, y, 0], [0, 0, z]] as const).filter(step => step.some(value => value !== 0));
  for (const edge of edges) add(near(edge));
  // As in the game, light doesn't get round a corner when both edges are blocked
  if (edges.length === 2 && blocked === 2) blocked = 3;
  else if (edges.length === 2) add(near([x, y, z]));
  return { light: Math.round(daylight / open) << 4 | Math.round(fromBlocks / open), blocked };
}

// withOwnLight gives the light on a face, with light from other blocks at least as strong as what
// the face gives off itself
function withOwnLight(light: number, look: FaceLook): number {
  return light & 0xf0 | Math.max(light & 15, look.light);
}

// spaceKey gives a space's place in a tile, from its X and Z in the tile, and its Y
function spaceKey(x: number, y: number, z: number): number {
  return ((y - LOWEST_Y) * TILE_WIDTH + z) * TILE_WIDTH + x;
}

// roundAwayFromZero rounds as reliefs' heights are, with halves away from 0
function roundAwayFromZero(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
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
  const channel = (value: number) => Math.min(255, Math.round(value * shade));
  return channel(colour >> 16) << 16 | channel(colour >> 8 & 0xff) << 8 | channel(colour & 0xff);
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

  add(first: number, second: number, third: number, fourth: number, fifth: number) {
    if (this.length === this.words.length) {
      const larger = new Uint32Array(this.words.length * 2);
      larger.set(this.words);
      this.words = larger;
    }
    this.words[this.length++] = first;
    this.words[this.length++] = second;
    this.words[this.length++] = third;
    this.words[this.length++] = fourth;
    this.words[this.length++] = fifth;
  }

  finish(): Uint32Array {
    return this.words.slice(0, this.length);
  }
}
