import { expect, test } from 'vitest';
import { readRelief, RELIEF_WIDTH } from './relief';

// The example in docs/relief-format.md, which the service's own test writes too: a relief with only
// its 2 most north-western pixels, at 0x102030 and 64 blocks high, then 0x302010 and 62 blocks high
function example(): Uint8Array {
  const pixels = RELIEF_WIDTH * RELIEF_WIDTH;
  const bytes = new Uint8Array(1 + 6 * pixels);
  bytes[0] = 1;
  const planes = [
    [0x10, 0x20, 0xd0], [0x20, 0x00, 0xe0], [0x30, 0xe0, 0xf0], [0xff, 0x00, 0x01], [0x40, 0xfe, 0xc2], [0x00, 0xff, 0xff],
  ];
  for (const [i, start] of planes.entries()) bytes.set(start, 1 + i * pixels);
  return bytes;
}

test('what the service writes is read', () => {
  const { colours, heights } = readRelief(example());
  expect([...colours.subarray(0, 12)]).toEqual([0x10, 0x20, 0x30, 255, 0x30, 0x20, 0x10, 255, 0, 0, 0, 0]);
  expect([...heights.subarray(0, 3)]).toEqual([64, 62, 0]);
  expect(colours.subarray(RELIEF_WIDTH * 4).every(value => value === 0)).toBe(true);
  expect(heights.every((height, i) => i < 2 || height === 0)).toBe(true);
});

test('another version, or a damaged relief, is refused', () => {
  const newer = example();
  newer[0] = 2;
  expect(() => readRelief(newer)).toThrow('version 2');
  expect(() => readRelief(example().subarray(0, 100))).toThrow('100 bytes');
});
