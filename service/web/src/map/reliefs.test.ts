import { expect, test } from 'vitest';
import { type Relief, reliefAbove, type ReliefPos } from '../relief/relief';
import { Camera } from './camera';
import type { DrawnRelief, Renderer } from './renderer';
import { Reliefs } from './reliefs';

// A renderer that only keeps where each relief is
const renderer = {
  addRelief: (pos: ReliefPos) => ({ pos, bytes: 1 }) as DrawnRelief,
  removeRelief: () => undefined,
} as Partial<Renderer> as Renderer;

const relief = {} as Relief;

// A camera looking straight down at 100, 100, which draws reliefs at level 1
function camera(): Camera {
  const camera = Object.assign(new Camera(), { width: 1200, height: 800, zoom: 0.5, pitch: Math.PI / 2 });
  camera.moveTo(100, 100);
  return camera;
}

// drawnAt lists where the reliefs drawn over the relief at 0, 0, at level 1, are from
function drawnAt(reliefs: Reliefs): ReliefPos[] {
  const isOver = (pos: ReliefPos) => pos.level === 1 && pos.x === 0 && pos.z === 0;
  return reliefs.inView(camera())
    .filter(({ part }) => isOver(part) || isOver(reliefAbove(part)))
    .map(({ relief }) => relief.pos);
}

test("a relief that's still loading has the loaded reliefs below it drawn instead", () => {
  const reliefs = new Reliefs(renderer, () => undefined);
  reliefs.add({ level: 0, x: 0, z: 0 }, relief);
  reliefs.add({ level: 0, x: 1, z: 1 }, relief);
  expect(drawnAt(reliefs)).toEqual([{ level: 0, x: 0, z: 0 }, { level: 0, x: 1, z: 1 }]);

  // One above it covers all of it, so it's drawn instead
  reliefs.add({ level: 2, x: 0, z: 0 }, relief);
  expect(drawnAt(reliefs)).toEqual([{ level: 2, x: 0, z: 0 }]);

  reliefs.add({ level: 1, x: 0, z: 0 }, relief);
  expect(drawnAt(reliefs)).toEqual([{ level: 1, x: 0, z: 0 }]);
});

test("nothing's drawn for a relief that's unexplored, or that has nothing loaded above or below", () => {
  const reliefs = new Reliefs(renderer, () => undefined);
  expect(drawnAt(reliefs)).toEqual([]);
  reliefs.add({ level: 0, x: 0, z: 0 }, relief);
  reliefs.add({ level: 1, x: 0, z: 0 }, undefined);
  expect(drawnAt(reliefs)).toEqual([]);
});
