// Reads tiles in the format that docs/chunk-format.md describes

// The format's version, which is the only one read
const VERSION = 1;

// DOWN and UP are the bits for a block's bottom and top in its visible sides. They're in the order
// of SIDES, then there's one for the inside.
export const DOWN = 1 << 0;
export const UP = 1 << 1;

// In the format, this bit of a block's sides says that it has some that show water
const SHOWS_WATER = 1 << 7;

const CHUNK_WIDTH = 16;
// With a space on each side of the chunk, as blocks' sides can face those
const SPACES_WIDTH = CHUNK_WIDTH + 2;
// How far it is from a block's own space to the one that each of its visible sides faces
const steps = [-(SPACES_WIDTH ** 2), SPACES_WIDTH ** 2, -SPACES_WIDTH, SPACES_WIDTH, -1, 1, 0];

// Message is some of a map's chunks
export interface Message {
  minY: number;
  // states and biomes are the names that chunks refer to by index
  states: string[];
  biomes: string[];
  chunks: Chunk[];
}

// Chunk is everything that can be seen of a chunk. Each of its blocks has an index in the lists.
export interface Chunk {
  x: number;
  z: number;
  // biomes has the index of each column's biome
  biomes: Uint32Array;
  // positions has where each block is, which is ((y - minY) * 16 + z) * 16 + x
  positions: Uint32Array;
  // states has the index of each block's state
  states: Uint32Array;
  // sides has the bits of each block's visible sides
  sides: Uint8Array;
  // waterSides has which of those show water that the block is in
  waterSides: Uint8Array;
  light: ChunkLight;
  // fluidCorners has how high the corners of each block's fluid's top are, in 255ths of a block. It
  // has a byte for each, with the north-west in the lowest, then the north-east, south-west, and
  // south-east. It's 0 for blocks without a fluid that can be seen.
  fluidCorners: Uint32Array;
  // passages has which sides of each of its sections open spaces join, from the bottom up, as
  // docs/chunk-format.md describes. It's empty if they're left out.
  passages: Uint8Array;
}

// FACED is the bit of a space in a ChunkLight that says a visible side faces it, so it's open
export const FACED = 1 << 8;

// ChunkLight is the light in the spaces around a chunk's visible blocks. Daylight is in the higher
// 4 bits of each, light from other blocks in the lower 4, and FACED is set on those that a visible
// side faces.
export class ChunkLight {
  constructor(private readonly spaces: Uint16Array, private readonly lowestLayer: number) {}

  // faced gives the light in the space that a block's visible side faces. 6 is its own.
  faced(position: number, side: number): number {
    return this.spaces[spaceAt(position, this.lowestLayer) + steps[side]!]! & 0xff;
  }

  // near gives the light in a space up to one away from a block's own each way, or undefined if no
  // visible side faces it
  near(position: number, x: number, y: number, z: number): number | undefined {
    const space = this.spaces[spaceAt(position, this.lowestLayer) + (y * SPACES_WIDTH + z) * SPACES_WIDTH + x]!;
    return space & FACED ? space & 0xff : undefined;
  }

  // at gives the light in one of the chunk's own spaces, from its X and Z in the chunk and its
  // layer, which is its Y less the message's `minY`, or undefined if no visible side faces it
  at(x: number, layer: number, z: number): number | undefined {
    const row = layer - this.lowestLayer + 1;
    if (row < 0 || row * SPACES_WIDTH ** 2 >= this.spaces.length) return undefined;
    const space = this.spaces[(row * SPACES_WIDTH + z + 1) * SPACES_WIDTH + x + 1]!;
    return space & FACED ? space & 0xff : undefined;
  }
}

// readMessage reads a message that's already been unzipped
export function readMessage(data: Uint8Array): Message {
  const reader = new Reader(data);
  const version = reader.number();
  if (version !== VERSION) throw new Error(`the map is in version ${version} of its format`);

  const message: Message = {
    minY: reader.signed(), states: reader.names(), biomes: reader.names(), chunks: [],
  };
  for (let left = reader.number(); left > 0; left--) message.chunks.push(readChunk(reader));
  if (!reader.finished) throw new Error('the map has more in it than it should');
  return message;
}

function readChunk(reader: Reader): Chunk {
  const x = reader.signed();
  const z = reader.signed();
  const biomes = reader.numbers(CHUNK_WIDTH ** 2);

  const count = reader.number();
  const positions = reader.numbers(count);
  for (let i = 1; i < count; i++) positions[i]! += positions[i - 1]!;
  const states = reader.numbers(count);
  const sides = reader.bytes(count).slice();

  const waterSides = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (sides[i]! & SHOWS_WATER) {
      sides[i]! &= ~SHOWS_WATER;
      waterSides[i] = reader.byte();
    }
  }
  const light = readLight(reader, positions, sides);
  const fluidCorners = readFluidCorners(reader, count);
  const passages = reader.bytes(reader.number() * 6);
  skipBanners(reader);
  return { x, z, biomes, positions, states, sides, waterSides, light, fluidCorners, passages };
}

// The service keeps banners apart from tiles, so tiles have none, but the format allows them
function skipBanners(reader: Reader) {
  for (let left = reader.number(); left > 0; left--) {
    reader.number();
    reader.text();
    reader.text();
  }
}

function readFluidCorners(reader: Reader, count: number): Uint32Array {
  const corners = new Uint32Array(count);
  let index = 0;
  for (let left = reader.number(); left > 0; left--) {
    index += reader.number();
    if (index >= count) throw new Error("the map has a fluid's corners for a block that isn't there");
    const [northWest, northEast, southWest, southEast] = reader.bytes(4);
    corners[index] = (northWest! | northEast! << 8 | southWest! << 16 | southEast! << 24) >>> 0;
  }
  return corners;
}

// Each space that's faced is in the message once, in order, so they're all marked first to find
// which they are
function readLight(reader: Reader, positions: Uint32Array, sides: Uint8Array): ChunkLight {
  if (positions.length === 0) return new ChunkLight(new Uint16Array(), 0);

  const lowestLayer = layerOf(positions[0]!);
  const layers = layerOf(positions.at(-1)!) - lowestLayer + 1;
  const spaces = new Uint16Array((layers + 2) * SPACES_WIDTH ** 2);
  for (let i = 0; i < positions.length; i++) {
    const space = spaceAt(positions[i]!, lowestLayer);
    for (let side = 0; side < steps.length; side++) {
      if (sides[i]! >> side & 1) spaces[space + steps[side]!] = FACED;
    }
  }
  for (let space = 0; space < spaces.length; space++) {
    if (spaces[space]) spaces[space] = FACED | reader.byte();
  }
  return new ChunkLight(spaces, lowestLayer);
}

function layerOf(position: number): number {
  return position >> 8;
}

function spaceAt(position: number, lowestLayer: number): number {
  const z = position >> 4 & 15, x = position & 15;
  return ((layerOf(position) - lowestLayer + 1) * SPACES_WIDTH + z + 1) * SPACES_WIDTH + x + 1;
}

const decoder = new TextDecoder();

// Reader reads the format's numbers and names, and throws if the data ends early
class Reader {
  private at = 0;

  constructor(private readonly data: Uint8Array) {}

  get finished(): boolean {
    return this.at === this.data.length;
  }

  byte(): number {
    if (this.at >= this.data.length) throw new Error('the map ends early');
    return this.data[this.at++]!;
  }

  bytes(count: number): Uint8Array {
    if (this.at + count > this.data.length) throw new Error('the map ends early');
    return this.data.subarray(this.at, this.at += count);
  }

  number(): number {
    let number = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = this.byte();
      number |= (byte & 0x7f) << shift;
      if (byte < 0x80) return number >>> 0;
    }
  }

  signed(): number {
    const number = this.number();
    return number >>> 1 ^ -(number & 1);
  }

  numbers(count: number): Uint32Array {
    if (this.at + count > this.data.length) throw new Error('the map ends early');
    const numbers = new Uint32Array(count);
    for (let i = 0; i < count; i++) numbers[i] = this.number();
    return numbers;
  }

  names(): string[] {
    const names: string[] = [];
    for (let left = this.number(); left > 0; left--) names.push(this.text());
    return names;
  }

  text(): string {
    return decoder.decode(this.bytes(this.number()));
  }
}
