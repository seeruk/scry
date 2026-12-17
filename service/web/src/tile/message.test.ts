import { expect, test } from 'vitest';
import { readMessage } from './message';

const text = (value: string) => [...new TextEncoder().encode(value)];
const bytes = (...values: number[]) => new Uint8Array(values);

// The same chunk and bytes as in the connector's and the service's own tests, ChunkMessageTest and
// message_test.go, so that they all agree
const plains = [
  // Version 3, and -64
  3, 127,
  2, 15, ...text('minecraft:stone'), 18, ...text('minecraft:seagrass'),
  1, 16, ...text('minecraft:plains'),
  // One chunk, at -1 and 70, with the first biome in each column
  1, 1, 0x8c, 1, ...new Array<number>(256).fill(0),
  // Three blocks, at 1, 275, and 531, with their tops visible. The first two are the first state,
  // and the last is the second, with its inside visible too, and water on its top.
  3, 1, 0x92, 2, 0x80, 2, 0, 0, 1, 2, 2, 0xc2, 2,
  0xf0, 0xe4, 0xf0,
  // The last block's water has its corners at 227, 200, 227, and 255
  1, 2, 0xe3, 0xc8, 0xe3, 0xff,
  // No passages
  0,
];
// The same chunk on a cave map, with its passages, as in `plainsCaveBytes` in message_test.go. Its
// one section is open from every side to every other.
const plainsCave = [...plains.slice(0, -1), 1, ...new Array<number>(6).fill(0b111111)];

test('what the connector writes is read', () => {
  const { minY, states, biomes, chunks } = readMessage(bytes(...plains));
  expect(minY).toBe(-64);
  expect(states).toEqual(['minecraft:stone', 'minecraft:seagrass']);
  expect(biomes).toEqual(['minecraft:plains']);
  expect(chunks).toHaveLength(1);
  const chunk = chunks[0]!;
  expect([chunk.x, chunk.z]).toEqual([-1, 70]);
  expect([...chunk.positions]).toEqual([1, 275, 531]);
  expect([...chunk.states]).toEqual([0, 0, 1]);
  expect([...chunk.sides]).toEqual([0b10, 0b10, 0b1000010]);
  expect([...chunk.waterSides]).toEqual([0, 0, 0b10]);
  expect([...chunk.fluidCorners]).toEqual([0, 0, 0xffe3c8e3]);
  expect(chunk.passages).toHaveLength(0);
});

test("a chunk's passages are read", () => {
  const chunk = readMessage(bytes(...plainsCave)).chunks[0]!;
  expect([...chunk.passages]).toEqual(new Array<number>(6).fill(0b111111));
});

test('each side has the light in the space that it faces, even if another faces it too', () => {
  const chunk = readMessage(bytes(...plains)).chunks[0]!;
  expect(chunk.light.faced(1, 1)).toBe(0xf0);
  expect(chunk.light.faced(275, 1)).toBe(0xe4);
  // The seagrass's own space is the one above the second block
  expect(chunk.light.faced(531, 6)).toBe(0xe4);
  expect(chunk.light.faced(531, 1)).toBe(0xf0);
});

test('a chunk with nothing visible is read', () => {
  const empty = [3, 127, 0, 1, 16, ...text('minecraft:plains'), 1, 0, 0, ...new Array<number>(256).fill(0), 0, 0, 0];
  expect(readMessage(bytes(...empty)).chunks[0]!.positions).toHaveLength(0);
});

test('an older or newer version is refused', () => {
  expect(() => readMessage(bytes(2, ...plains.slice(1)))).toThrow('version 2');
  expect(() => readMessage(bytes(4, ...plains.slice(1)))).toThrow('version 4');
});

test("a fluid's corners for a block that isn't there are refused", () => {
  expect(() => readMessage(bytes(...plains.slice(0, -6), 3, ...plains.slice(-5)))).toThrow("isn't there");
});

test('a message that ends early, or has something left over, is refused', () => {
  for (let length = 0; length < plains.length; length++) {
    expect(() => readMessage(bytes(...plains.slice(0, length))), `${length} bytes`).toThrow();
  }
  expect(() => readMessage(bytes(...plains, 0))).toThrow('more in it');
});
