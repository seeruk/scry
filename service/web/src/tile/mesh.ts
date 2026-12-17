import { type Layer, SIDES } from '../looks/asset-pack';
import type { BiomeColours } from '../looks/biomes';
import type { BlockLook, FluidLook, Tint } from '../looks/block-looks';
import { FACINGS, type FaceLook, SIDE_STEPS } from '../looks/faces';
import type { Looks } from '../looks/looks';
import { DARKEST, hillshade, NOTHING } from './hillshade';
import { type Chunk, DOWN, type Message, UP } from './message';

// TILE_WIDTH is how many blocks wide a tile is, and TILE_CHUNKS is how many chunks
export const TILE_CHUNKS = 8;
export const TILE_WIDTH = TILE_CHUNKS * 16;

// FACE_WORDS is how many 32-bit numbers each face in a Mesh has, which fill a texel:
//
// - Where its block is in the tile: 7 bits of X, 7 of Z, and 12 of its Y above LOWEST_Y. Then 6
//   bits for how hillshaded it is, in HILLSHADE_STEPs from LEVEL_HILLSHADE.
// - 18 bits for the face's index in the looks' shapes, then 2 bits for each of its corners, in the
//   order of the shape's, for how many of the blocks around it are in the way of light. Then 6 bits
//   for how many blocks of water it's under, up to MOST_DEPTH.
// - The daylight at each of its corners, in LIGHT_BITS each, from the lowest, in LIGHT_STEPS of a
//   level. Then the lower 4 bits of its tint's index in the Mesh's `tints`.
// - The light from other blocks at each of its corners, in the same way. Then the higher 4 bits of
//   its tint's index.
//
// A fluid's face is lit evenly, so its last 2 words have the heights of the corners of the fluid's
// top instead, as in a Chunk's `fluidCorners`. The third has the first 3 corners' in its lower 24
// bits, and the fourth has the last corner's in its lower 8, then the face's daylight and its light
// from other blocks, in LIGHT_BITS each. Both still end with half of the tint's index.
export const FACE_WORDS = 4;

// LIGHT_STEPS is how many steps each level of light at a face's corners is split into, so the
// averages that smooth lighting makes keep most of their fractions, and LIGHT_BITS is how many bits
// each corner's light takes
export const LIGHT_STEPS = 8;
export const LIGHT_BITS = 7;

// LOWEST_Y is the lowest that the game lets any world go
export const LOWEST_Y = -2048;

// HILLSHADE_STEP is how much lighter or darker each step of a face's hillshade makes it, and
// LEVEL_HILLSHADE is the step for level ground, which makes it neither
export const HILLSHADE_STEP = 1 / 64;
export const LEVEL_HILLSHADE = Math.ceil((1 - DARKEST) / HILLSHADE_STEP);

const WHITE = 0xffffff;
const NOT_FLUID = 0;
const NO_WATER = -Infinity;

// DOWNWARD is the `facing` of faces that point straight down
const DOWNWARD = SIDES.indexOf('down');

// The most blocks of water that a face is darkened by, and the most tints a tile can have, as many
// as fit in their bits of a face's words
const MOST_DEPTH = 63;
const MOST_TINTS = 256;

// LIGHT_MASK has the bits of one corner's light, and EVERY_CORNER is what a corner's light is
// multiplied by to give every corner the same
const LIGHT_MASK = (1 << LIGHT_BITS) - 1;
const EVERY_CORNER = 1 | 1 << LIGHT_BITS | 1 << 2 * LIGHT_BITS | 1 << 3 * LIGHT_BITS;

// TilePos is where a tile is on its map, in tiles
export interface TilePos {
  x: number;
  z: number;
}

// tileKey identifies a tile, so it's unique among every world's maps'
export function tileKey(world: string, map: string, pos: TilePos): string {
  return `${world}/${map}/${pos.x},${pos.z}`;
}

// Mesh is every face of a tile that can be seen, ready to draw. Every view looks down, so it leaves
// out faces that point straight down, which none of them see.
export interface Mesh {
  // solid has the faces whose textures can't be seen through, and cutout those with holes in them.
  // Their faces are grouped by their `facing`, then by section, with a group for every `facing` and
  // section.
  solid: LayerFaces;
  cutout: LayerFaces;
  // translucent has the faces that can be partly seen through, which are drawn after the others,
  // from the back to the front. They're grouped by section, chunk by chunk in the order `sectionOf`
  // gives their lowest sections, with each chunk's sections from the bottom up, as
  // `groupInChunks` gives. Every `facing` is in the same group.
  translucent: LayerFaces;
  // orders has the other orders translucent faces can be drawn in, with ORDERS numbers for each
  // face: which face to draw in its place in each order, as `orderFor` numbers them from 1.
  orders: Uint32Array;
  // bottom and top are how low and high its blocks go
  bottom: number;
  top: number;
  // chunkBottoms and chunkTops are how low and high the blocks in each of its chunks go, by the
  // number `sectionOf` gives the chunk's lowest section. They're both 0 for a chunk with none.
  chunkBottoms: Int16Array;
  chunkTops: Int16Array;
  // layers is how many sections high it is, from the message's `minY` up to its highest block
  layers: number;
  // tints has the colours that faces are multiplied by, as 0xRRGGBB, which they pick by their index
  tints: Uint32Array;
}

// LayerFaces is the faces of a tile in one layer, in groups by the section their block's in, as
// `Mesh` says for each layer. A tile's sections are numbered from the message's `minY` up, 16
// blocks at a time, and then by chunk, along X and then Z, as `sectionOf` gives. Within a group,
// faces are in the order of their blocks.
export interface LayerFaces {
  // words has each face's FACE_WORDS, in the order of their groups
  words: Uint32Array;
  // ends has where each group of faces ends in `words`, in faces, with groups up to the tile's
  // highest section with blocks in it
  ends: Uint32Array;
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

// sectionOf gives the number of a section in its tile, from its chunk's X and Z in the tile, and
// how many sections up from the message's `minY` it is
export function sectionOf(x: number, layer: number, z: number): number {
  return (layer * TILE_CHUNKS + z) * TILE_CHUNKS + x;
}

// ORDERS is how many orders translucent faces can be drawn in, other than the order they're in
export const ORDERS = 3;

// orderFor gives the order to draw translucent faces in, from 1 to ORDERS, or 0 for the order
// they're in, from whether the camera's towards the east and the south. A face can only be in front
// of another, in the same layer of a chunk, if it's nearer along X or Z, so each quarter turn of
// the camera has an order of its own.
export function orderFor(towardsEast: boolean, towardsSouth: boolean): number {
  return (towardsEast ? 0 : 1) | (towardsSouth ? 0 : 2);
}

// groupInChunks gives the group of a section's translucent faces, from the number `sectionOf` gives
// the section, and how many sections high its tile is
function groupInChunks(section: number, layers: number): number {
  const chunks = TILE_CHUNKS * TILE_CHUNKS;
  return section % chunks * layers + Math.floor(section / chunks);
}

// runsShown gives the runs of a layer's faces with the `facing`s that `shown` is true for, in the
// sections that `seen` is nonzero for, from its `ends`. It gives where each run starts and ends, in
// faces, joining groups next to each other. There are at most `most` runs, so if there'd be more,
// those with the fewest faces between them are joined, along with the faces between.
export function runsShown(
  ends: Uint32Array, shown: readonly boolean[], seen: Uint8Array, most: number,
): [start: number, end: number][] {
  const runs: [start: number, end: number][] = [];
  const sections = ends.length / FACINGS;
  for (let facing = 0; facing < FACINGS; facing++) {
    if (!shown[facing]) continue;
    for (let section = 0; section < sections; section++) {
      const group = facing * sections + section;
      const start = group === 0 ? 0 : ends[group - 1]!, end = ends[group]!;
      if (!seen[section] || start === end) continue;
      const last = runs.at(-1);
      if (last?.[1] === start) last[1] = end;
      else runs.push([start, end]);
    }
  }
  return joinedUpTo(runs, most);
}

// runsBackToFront gives the runs of a tile's translucent faces, from their `ends`, in the sections
// that `seen` is nonzero for, a chunk at a time from the furthest to the nearest. `towardsEast` is
// whether the camera is to the east, so chunks to the west are further, and `towardsSouth` is the
// same for the south. A chunk's seen sections are one run, with any that aren't seen between them,
// and it carries on into the run before it when they're side by side.
export function runsBackToFront(
  ends: Uint32Array, layers: number, seen: Uint8Array, towardsEast: boolean, towardsSouth: boolean,
): [start: number, end: number][] {
  const runs: [start: number, end: number][] = [];
  const along = (step: number, forwards: boolean) => forwards ? step : TILE_CHUNKS - 1 - step;
  for (let row = 0; row < TILE_CHUNKS; row++) {
    const z = along(row, towardsSouth);
    for (let column = 0; column < TILE_CHUNKS; column++) {
      const x = along(column, towardsEast);
      const run = chunkRun(ends, layers, seen, x, z);
      if (!run) continue;
      const last = runs.at(-1);
      if (last?.[1] === run[0]) last[1] = run[1];
      else runs.push(run);
    }
  }
  return runs;
}

// chunkRun gives the run of a chunk's translucent faces from its lowest seen section with any to
// its highest, from its X and Z in the tile, or undefined if they have none
function chunkRun(
  ends: Uint32Array, layers: number, seen: Uint8Array, x: number, z: number,
): [start: number, end: number] | undefined {
  let run: [start: number, end: number] | undefined;
  for (let layer = 0; layer < layers; layer++) {
    const section = sectionOf(x, layer, z), group = groupInChunks(section, layers);
    const start = group === 0 ? 0 : ends[group - 1]!, end = ends[group]!;
    if (!seen[section] || start === end) continue;
    if (run) run[1] = end;
    else run = [start, end];
  }
  return run;
}

// ordersOf gives a layer's faces' other orders, as Mesh has them. Within each group, faces are put
// in order of their blocks from the bottom up, then along Z and X from the furthest from the
// camera, keeping the order of each block's faces.
function ordersOf({ words, ends }: LayerFaces): Uint32Array {
  const count = words.length / FACE_WORDS;
  const orders = new Uint32Array(count * ORDERS);
  // Each face's key is its block's, with its index under it, so a block's faces stay in order
  const keys = new Float64Array(count);
  for (let order = 1; order <= ORDERS; order++) {
    for (let i = 0; i < count; i++) keys[i] = blockKey(words[i * FACE_WORDS]!, order) * FACES_IN_KEY + i;
    let start = 0;
    for (const end of ends) {
      keys.subarray(start, end).sort();
      for (let i = start; i < end; i++) orders[i * ORDERS + order - 1] = keys[i]! % FACES_IN_KEY;
      start = end;
    }
  }
  return orders;
}

// FACES_IN_KEY is more than the most faces a layer can have, so a face's index fits under its
// block's in its key
const FACES_IN_KEY = 2 ** 27;

// blockKey gives a number that puts blocks in an order, from the first of a face's FACE_WORDS: from
// the bottom up, then along Z and X, going south and east, or north and west for an `order` with
// the camera that way
function blockKey(place: number, order: number): number {
  const x = place & 127, z = place >> 7 & 127, y = place >> 14 & 4095;
  const alongX = order & 1 ? 127 - x : x, alongZ = order & 2 ? 127 - z : z;
  return (y << 14 | alongZ << 7 | alongX) >>> 0;
}

// Joins the runs with the fewest faces between them, until there are at most `most`
function joinedUpTo(runs: [start: number, end: number][], most: number): [start: number, end: number][] {
  if (runs.length <= most) return runs;
  const gaps = runs.slice(1).map(([start], i) => start - runs[i]![1]);
  // Every gap as narrow as the widest one that has to be closed is, which closes a few more than
  // needed if some are just as wide
  const widest = [...gaps].sort((a, b) => a - b)[runs.length - most - 1]!;
  const joined = [runs[0]!];
  gaps.forEach((gap, i) => {
    if (gap <= widest) joined.at(-1)![1] = runs[i + 1]![1];
    else joined.push(runs[i + 1]!);
  });
  return joined;
}

class MeshBuilder {
  private readonly layers: Record<Layer, Words> = { solid: new Words(), cutout: new Words(), translucent: new Words() };
  private readonly blocks: BlockLook[];
  private readonly biomes: BiomeColours[];
  // surfaces has the Y of the block that each column's height is from, if it has any blocks
  private readonly surfaces: Float64Array;
  private readonly hillshades: Float32Array;
  private readonly fullBlocks: FullBlocks;
  // chunks has the tile's chunks, by their X and Z in it, in chunks
  private readonly chunks: (Chunk | undefined)[] = new Array(TILE_CHUNKS * TILE_CHUNKS);
  private readonly tints = new Tints();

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
    this.fullBlocks = this.findFullBlocks();
    for (const chunk of message.chunks) {
      this.chunks[chunkKey(chunk.x - pos.x * TILE_CHUNKS, chunk.z - pos.z * TILE_CHUNKS)] = chunk;
    }
  }

  // Finds a state's look, which is the missing cube if it's shown for states without one
  private lookOf(state: string): BlockLook {
    const look = this.looks.blocks.find(state);
    if (!look.isMissing || !this.options.showMissing) return look;
    return { ...look, variants: [this.looks.blocks.missing], totalWeight: 1, isFullBlock: true, top: look.top ?? 1 };
  }

  build(): Mesh {
    let bottom = Infinity, top = -Infinity;
    const chunkBottoms = new Int16Array(TILE_CHUNKS * TILE_CHUNKS);
    const chunkTops = new Int16Array(TILE_CHUNKS * TILE_CHUNKS);
    for (const chunk of this.message.chunks) {
      if (chunk.positions.length === 0) continue;
      this.addChunk(chunk);
      const inTile = sectionOf(chunk.x - this.pos.x * TILE_CHUNKS, 0, chunk.z - this.pos.z * TILE_CHUNKS);
      chunkBottoms[inTile] = this.height(chunk.positions[0]!);
      chunkTops[inTile] = this.height(chunk.positions.at(-1)!) + 1;
      bottom = Math.min(bottom, chunkBottoms[inTile]);
      top = Math.max(top, chunkTops[inTile]);
    }
    const layers = top === -Infinity ? 0 : (top - 1 - this.message.minY >> 4) + 1;
    const sections = layers * TILE_CHUNKS * TILE_CHUNKS;
    const { solid, cutout, translucent } = this.layers;
    const byFacing = (facing: number, section: number) => facing * sections + section;
    const translucentFaces = translucent.finish(sections, (_, section) => groupInChunks(section, layers));
    return {
      solid: solid.finish(FACINGS * sections, byFacing),
      cutout: cutout.finish(FACINGS * sections, byFacing),
      translucent: translucentFaces,
      orders: ordersOf(translucentFaces),
      bottom,
      top,
      chunkBottoms,
      chunkTops,
      layers,
      tints: Uint32Array.from(this.tints.colours),
    };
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
  private findFullBlocks(): FullBlocks {
    let layers = 0;
    for (const { positions } of this.message.chunks) {
      if (positions.length > 0) layers = Math.max(layers, (positions.at(-1)! >> 8) + 1);
    }
    const found = new FullBlocks(this.message.minY, layers);
    for (const chunk of this.message.chunks) {
      for (let i = 0; i < chunk.positions.length; i++) {
        if (!this.blocks[chunk.states[i]!]!.isFullBlock) continue;
        const position = chunk.positions[i]!, column = this.columnOf(chunk, position);
        found.add(column % TILE_WIDTH, this.height(position), Math.floor(column / TILE_WIDTH));
      }
    }
    return found;
  }

  // Gives the light in a space in the tile, from the chunk it's in, or undefined if the chunk
  // doesn't have it
  private lightInTile(x: number, y: number, z: number): number | undefined {
    const chunk = this.chunks[chunkKey(x >> 4, z >> 4)];
    return chunk?.light.at(x & 15, y - this.message.minY, z & 15);
  }

  // Guesses the light in a space just past the tile's edge, carrying on from the two spaces before
  // it in the tile, as the next tile isn't there to look in. It's undefined if the light in either
  // of them can't be told.
  private lightPastTile(x: number, y: number, z: number): number | undefined {
    const edgeX = Math.min(Math.max(x, 0), TILE_WIDTH - 1), edgeZ = Math.min(Math.max(z, 0), TILE_WIDTH - 1);
    const atEdge = this.lightInTile(edgeX, y, edgeZ);
    const before = this.lightInTile(2 * edgeX - x, y, 2 * edgeZ - z);
    if (atEdge === undefined || before === undefined) return undefined;
    const carriedOn = (shift: number) => {
      const level = 2 * (atEdge >> shift & 15) - (before >> shift & 15);
      return Math.min(Math.max(level, 0), 15) << shift;
    };
    return carriedOn(4) | carriedOn(0);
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
        // A position has the block's Y less `minY` from its 8th bit, so its section's from its 12th
        section: sectionOf(chunk.x - this.pos.x * TILE_CHUNKS, position >> 12, chunk.z - this.pos.z * TILE_CHUNKS),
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
      depths[i] = Math.min(MOST_DEPTH, Math.max(0, surfaces[column]! - height));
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

  private addFluid(block: PlacedBlock, fluid: FluidLook, sides: number, corners: number) {
    const colour = fluid.isWater ? block.biome.water : WHITE;
    for (let side = 0; side < fluid.faces.length; side++) {
      if (sides >> side & 1) this.addFace(block, fluid.faces[side]!, side, colour, corners);
    }
  }

  private addFace(
    { chunk, index, place, section, depth, hillshade }: PlacedBlock, face: number, side: number, colour: number,
    corners: number,
  ) {
    const look = this.looks.blocks.faces.looks[face]!;
    if (look.facing === DOWNWARD) return;
    // Faces are only hillshaded as much as they face up
    const steps = Math.round((hillshade - 1) * look.upward / HILLSHADE_STEP) + LEVEL_HILLSHADE;
    const position = chunk.positions[index]!;
    const lit = this.options.smoothLighting && look.smoothing
      ? this.smoothLight(chunk, position, look)
      : flatLight(chunk.light.faced(position, side), look);
    // Water's own faces are its surface, so only what's behind them is tinted by its depth
    const tintedBy = look.layer === 'translucent' ? 0 : depth;
    let third = lit.daylight, fourth = lit.fromBlocks;
    if (look.isFluid) {
      third = corners & 0xffffff;
      fourth = corners >>> 24 | (lit.daylight & LIGHT_MASK) << 8 | (lit.fromBlocks & LIGHT_MASK) << 8 + LIGHT_BITS;
    }
    const tint = this.tints.add(colour);
    this.layers[look.layer].add(
      look.facing,
      section,
      (place | steps << 26) >>> 0,
      (face | lit.blocked << 18 | tintedBy << 26) >>> 0,
      (third | (tint & 15) << 28) >>> 0,
      (fourth | tint >> 4 << 28) >>> 0,
    );
  }

  // Gives each corner of a face the average light of the open spaces that meet there, in front of
  // it, as the game's smooth lighting does. Spaces with full blocks in them are in the way of the
  // light. A chunk only has the light in spaces that its own visible sides face, so spaces in the
  // next chunk are looked up there. Spaces past the tile's edge are guessed from the two before
  // them. Any others can't be told, so they're left out.
  private smoothLight(chunk: Chunk, position: number, look: FaceLook): CornerLight {
    const { side, onSide, corners } = look.smoothing!;
    const [frontX, frontY, frontZ] = onSide ? SIDE_STEPS[side]! : [0, 0, 0];
    const front = chunk.light.near(position, frontX, frontY, frontZ);
    if (front === undefined) return flatLight(chunk.light.faced(position, side), look);

    const column = this.columnOf(chunk, position), y = this.height(position);
    const x = column % TILE_WIDTH, z = Math.floor(column / TILE_WIDTH);
    const near = (stepX: number, stepY: number, stepZ: number): Space => {
      const nearX = x + frontX + stepX, nearY = y + frontY + stepY, nearZ = z + frontZ + stepZ;
      const inTile = nearX >= 0 && nearX < TILE_WIDTH && nearZ >= 0 && nearZ < TILE_WIDTH;
      if (inTile && this.fullBlocks.has(nearX, nearY, nearZ)) return IN_BLOCK;
      const own = chunk.light.near(position, frontX + stepX, frontY + stepY, frontZ + stepZ);
      if (own !== undefined) return own;
      if (inTile) return this.lightInTile(nearX, nearY, nearZ);
      return this.lightPastTile(nearX, nearY, nearZ);
    };
    let daylight = 0, fromBlocks = 0, blocked = 0;
    for (let i = 0; i < corners.length; i++) {
      const lit = lightAtCorner(front, corners[i]!, near);
      daylight |= lit.daylight << i * LIGHT_BITS;
      fromBlocks |= withOwnLight(lit.fromBlocks, look) << i * LIGHT_BITS;
      blocked |= lit.blocked << i * 2;
    }
    return { daylight: daylight >>> 0, fromBlocks: fromBlocks >>> 0, blocked };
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
  // section is the number of the section it's in, as `sectionOf` gives it
  section: number;
  biome: BiomeColours;
  depth: number;
  // hillshade is how much lighter or darker its faces that point up are
  hillshade: number;
}

// CornerLight is the daylight and light from other blocks at a face's corners, and how many blocks
// are in the way of it at each, as they're written in a Mesh's face
interface CornerLight {
  daylight: number;
  fromBlocks: number;
  blocked: number;
}

// flatLight gives each corner of a face the same light, from the space it faces
function flatLight(light: number, look: FaceLook): CornerLight {
  const daylight = (light >> 4) * LIGHT_STEPS, fromBlocks = withOwnLight((light & 15) * LIGHT_STEPS, look);
  return { daylight: daylight * EVERY_CORNER, fromBlocks: fromBlocks * EVERY_CORNER, blocked: 0 };
}

// FullBlocks has where a tile's visible full blocks are, with a bit for each space in the tile from
// its message's `minY` up to the top of its highest block
class FullBlocks {
  private readonly bits: Uint32Array;

  constructor(private readonly minY: number, private readonly layers: number) {
    this.bits = new Uint32Array(Math.ceil(layers * TILE_WIDTH * TILE_WIDTH / 32));
  }

  // add marks a space as having a full block, from its X and Z in the tile, and its Y
  add(x: number, y: number, z: number) {
    const index = this.indexOf(x, y, z);
    this.bits[index >> 5]! |= 1 << (index & 31);
  }

  // has tells if a space has a full block, from its X and Z in the tile, and its Y
  has(x: number, y: number, z: number): boolean {
    const layer = y - this.minY;
    if (layer < 0 || layer >= this.layers) return false;
    const index = this.indexOf(x, y, z);
    return (this.bits[index >> 5]! >>> (index & 31) & 1) === 1;
  }

  private indexOf(x: number, y: number, z: number): number {
    return ((y - this.minY) * TILE_WIDTH + z) * TILE_WIDTH + x;
  }
}

// Step is a way to go from one space to another, as X, Y, and Z
type Step = readonly [number, number, number];

// Space is the light in a space, IN_BLOCK if it's in a block, or undefined if it can't be told
type Space = number | typeof IN_BLOCK | undefined;
const IN_BLOCK = 'in block';

// lightAtCorner gives the average light of the space in front of a face and the open spaces next to
// it at one of its corners, in LIGHT_STEPS, and how many blocks there are in the way
function lightAtCorner(front: number, [x, y, z]: Step, near: Near): CornerLight {
  let daylight = front >> 4, fromBlocks = front & 15, open = 1, blocked = 0;
  const add = (space: Space) => {
    if (space === IN_BLOCK) blocked++;
    if (typeof space !== 'number') return;
    daylight += space >> 4;
    fromBlocks += space & 15;
    open++;
  };

  // The spaces along each edge that meets at the corner, then the one in the corner between them
  if (x !== 0) add(near(x, 0, 0));
  if (y !== 0) add(near(0, y, 0));
  if (z !== 0) add(near(0, 0, z));
  const edges = Number(x !== 0) + Number(y !== 0) + Number(z !== 0);
  // As in the game, light doesn't get round a corner when both edges are blocked
  if (edges === 2 && blocked === 2) blocked = 3;
  else if (edges === 2) add(near(x, y, z));
  const inSteps = (sum: number) => Math.round(sum * LIGHT_STEPS / open);
  return { daylight: inSteps(daylight), fromBlocks: inSteps(fromBlocks), blocked };
}

// Near gives the light in a space next to the one in front of a face, from the way to it
type Near = (x: number, y: number, z: number) => Space;

// withOwnLight gives the light from other blocks at a face's corner, in LIGHT_STEPS, at least as
// strong as what the face gives off itself
function withOwnLight(fromBlocks: number, look: FaceLook): number {
  return Math.max(fromBlocks, look.light * LIGHT_STEPS);
}

// chunkKey gives a chunk's place in a tile, from its X and Z in the tile, in chunks
function chunkKey(x: number, z: number): number {
  return z * TILE_CHUNKS + x;
}

// roundAwayFromZero rounds as reliefs' heights are, with halves away from 0
function roundAwayFromZero(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

function colourOf(tint: Tint | undefined, biome: BiomeColours): number {
  if (tint === undefined) return WHITE;
  return typeof tint === 'number' ? tint : biome[tint];
}

// scramble turns a position into a number that looks random
function scramble(x: number, y: number, z: number): number {
  let hash = Math.imul(x, 3129871) ^ Math.imul(z, 116129781) ^ y;
  hash = Math.imul(hash ^ hash >>> 15, 0x2c1b3c6d);
  hash = Math.imul(hash ^ hash >>> 12, 0x297a2d39);
  return (hash ^ hash >>> 15) >>> 0;
}

// Words collects faces' FACE_WORDS, with the `facing` and section of each
class Words {
  private words = new Uint32Array(FACE_WORDS * 16384);
  private facings = new Uint8Array(16384);
  private sections = new Uint16Array(16384);
  private count = 0;

  add(facing: number, section: number, first: number, second: number, third: number, fourth: number) {
    if (this.count === this.facings.length) this.grow();
    const at = this.count * FACE_WORDS;
    this.words[at] = first;
    this.words[at + 1] = second;
    this.words[at + 2] = third;
    this.words[at + 3] = fourth;
    this.facings[this.count] = facing;
    this.sections[this.count++] = section;
  }

  private grow() {
    const words = new Uint32Array(this.words.length * 2);
    words.set(this.words);
    this.words = words;
    const facings = new Uint8Array(this.facings.length * 2);
    facings.set(this.facings);
    this.facings = facings;
    const sections = new Uint16Array(this.sections.length * 2);
    sections.set(this.sections);
    this.sections = sections;
  }

  // finish gives the faces in `groups` groups, putting each in the one `groupOf` gives from its
  // `facing` and section, and keeping the order they were added in within each group
  finish(groups: number, groupOf: (facing: number, section: number) => number): LayerFaces {
    const group = (i: number) => groupOf(this.facings[i]!, this.sections[i]!);
    const ends = new Uint32Array(groups);
    for (let i = 0; i < this.count; i++) ends[group(i)]!++;
    for (let i = 1; i < ends.length; i++) ends[i]! += ends[i - 1]!;
    // Each group's next face goes where the group before it ends
    const next = new Uint32Array(ends.length);
    for (let i = 1; i < ends.length; i++) next[i] = ends[i - 1]!;
    const words = new Uint32Array(this.count * FACE_WORDS);
    for (let i = 0; i < this.count; i++) {
      const face = this.words.subarray(i * FACE_WORDS, (i + 1) * FACE_WORDS);
      words.set(face, next[group(i)]!++ * FACE_WORDS);
    }
    return { words, ends };
  }
}

// Tints collects the colours that a tile's faces are multiplied by, up to MOST_TINTS. Once there
// are that many, each new colour is swapped for the closest of them.
class Tints {
  readonly colours: number[] = [];
  private readonly indexes = new Map<number, number>();

  // add adds a colour, as 0xRRGGBB, if it's new, and gives its index in `colours`
  add(colour: number): number {
    const known = this.indexes.get(colour);
    if (known !== undefined) return known;
    const index = this.colours.length < MOST_TINTS ? this.colours.push(colour) - 1 : this.closest(colour);
    this.indexes.set(colour, index);
    return index;
  }

  private closest(colour: number): number {
    const distance = (other: number) =>
      [16, 8, 0].reduce((sum, shift) => sum + ((colour >> shift & 255) - (other >> shift & 255)) ** 2, 0);
    let closest = 0, closestDistance = Infinity;
    this.colours.forEach((other, i) => {
      const otherDistance = distance(other);
      if (otherDistance < closestDistance) [closest, closestDistance] = [i, otherDistance];
    });
    return closest;
  }
}
