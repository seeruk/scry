import { expect, test } from 'vitest';
import { Glides } from './glides';
import type { PlayerStatus } from './status';

function at(x: number, dimension = 'minecraft:overworld'): PlayerStatus[] {
  return [{ id: 'a', name: 'SeerUK', colour: '#33d6b4', place: { dimension, x, y: 64, z: 0 } }];
}

test('players are drawn where they are at first', () => {
  const glides = new Glides();
  glides.set(at(10), 1000);
  expect(glides.placeAt('a', 1000)?.x).toBe(10);
  expect(glides.isGliding(1000)).toBe(false);
});

test('players glide to where they are over the time between statuses', () => {
  const glides = new Glides();
  glides.set(at(10), 1000);
  glides.set(at(20), 2000);
  expect(glides.placeAt('a', 2500)?.x).toBe(15);
  expect(glides.isGliding(2500)).toBe(true);
  expect(glides.placeAt('a', 3000)?.x).toBe(20);
  expect(glides.isGliding(3000)).toBe(false);
});

test("players who stay where they are aren't gliding", () => {
  const glides = new Glides();
  glides.set(at(10), 1000);
  glides.set(at(10), 2000);
  expect(glides.isGliding(2500)).toBe(false);
});

test('players glide on from where they were drawn when a status comes early', () => {
  const glides = new Glides();
  glides.set(at(10), 1000);
  glides.set(at(20), 2000);
  glides.set(at(20), 2500);
  expect(glides.placeAt('a', 2500)?.x).toBe(15);
  expect(glides.placeAt('a', 3000)).toMatchObject({ x: 20 });
});

test('players who go far, or to another dimension, are drawn there straight away', () => {
  const glides = new Glides();
  glides.set(at(10), 1000);
  glides.set(at(100), 2000);
  expect(glides.placeAt('a', 2000)?.x).toBe(100);
  glides.set(at(100, 'minecraft:the_nether'), 3000);
  expect(glides.placeAt('a', 3000)?.dimension).toBe('minecraft:the_nether');
});

test('players without a place have none', () => {
  const glides = new Glides();
  glides.set(at(10), 1000);
  glides.set([{ id: 'a', name: 'SeerUK', colour: '#33d6b4' }], 2000);
  expect(glides.placeAt('a', 2000)).toBeUndefined();
});
