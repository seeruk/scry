// Reads tiles in the format that docs/chunk-format.md describes

const VERSION = 1;

// UP is the bit for a block's top in its visible sides. They're in the order of SIDES, then there's
// one for the inside.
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
}

// ChunkLight is the light in the spaces around a chunk's visible blocks. Daylight is in the higher
// 4 bits, and light from other blocks in the lower 4.
export class ChunkLight {
  constructor(private readonly spaces: Uint8Array, private readonly lowestLayer: number) {}

  // faced gives the light in the space that a block's visible side faces. 6 is its own.
  faced(position: number, side: number): number {
    return this.spaces[spaceAt(position, this.lowestLayer) + steps[side]!]!;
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
  return { x, z, biomes, positions, states, sides, waterSides, light: readLight(reader, positions, sides) };
}

// Each space that's faced is in the message once, in order, so they're all marked first to find
// which they are
function readLight(reader: Reader, positions: Uint32Array, sides: Uint8Array): ChunkLight {
  if (positions.length === 0) return new ChunkLight(new Uint8Array(), 0);

  const lowestLayer = layerOf(positions[0]!);
  const layers = layerOf(positions.at(-1)!) - lowestLayer + 1;
  const spaces = new Uint8Array((layers + 2) * SPACES_WIDTH ** 2);
  for (let i = 0; i < positions.length; i++) {
    const space = spaceAt(positions[i]!, lowestLayer);
    for (let side = 0; side < steps.length; side++) {
      if (sides[i]! >> side & 1) spaces[space + steps[side]!] = 1;
    }
  }
  for (let space = 0; space < spaces.length; space++) {
    if (spaces[space]) spaces[space] = reader.byte();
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
    const decoder = new TextDecoder();
    const names: string[] = [];
    for (let left = this.number(); left > 0; left--) names.push(decoder.decode(this.bytes(this.number())));
    return names;
  }
}
