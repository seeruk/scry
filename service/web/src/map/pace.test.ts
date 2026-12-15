import { expect, test } from 'vitest';
import { MAX_RELIEF_ZOOM, MIN_RELIEF_ZOOM } from './camera';
import { FrameCounter, ReliefZoomFinder } from './pace';
import type { FrameRate } from './settings';

// framesOf records frames that each come `sinceLast` milliseconds after the last, aiming for 60 a
// second unless `frameRate` says otherwise, and says whether any of them moved the zoom
function framesOf(finder: ReliefZoomFinder, count: number, sinceLast: number, frameRate: FrameRate = 60): boolean {
  let moved = false;
  for (let i = 0; i < count; i++) moved = finder.recordFrame(sinceLast, frameRate) || moved;
  return moved;
}

test('blocks are drawn less far out once too many frames are late, and further out when none are', () => {
  const slow = new ReliefZoomFinder(2.5);
  expect(framesOf(slow, 60, 40)).toBe(true);
  expect(slow.zoom).toBeGreaterThan(2.5);

  const fast = new ReliefZoomFinder(2.5);
  expect(framesOf(fast, 60, 16.7)).toBe(true);
  expect(fast.zoom).toBeLessThan(2.5);
});

test('frames are on time if they come as often as the screen shows them', () => {
  // A screen that shows 30 frames a second, e.g. on a phone saving its battery
  const finder = Object.assign(new ReliefZoomFinder(2.5), { screenFrame: 1000 / 30 });
  framesOf(finder, 60, 34);
  expect(finder.zoom).toBeLessThan(2.5);
});

test("aiming for as many frames as the screen shows, frames are late if they miss the screen's", () => {
  // A screen that shows 120 frames a second, which frames at 60 a second keep up with half of
  const screen = () => Object.assign(new ReliefZoomFinder(2.5), { screenFrame: 1000 / 120 });
  const slow = screen(), fast = screen();
  framesOf(slow, 60, 16.7, 'screen');
  framesOf(fast, 60, 8.4, 'screen');
  expect(slow.zoom).toBeGreaterThan(2.5);
  expect(fast.zoom).toBeLessThan(2.5);
});

test("frames after the map's still don't count, and the zoom stays within its limits", () => {
  const finder = new ReliefZoomFinder(MIN_RELIEF_ZOOM);
  expect(framesOf(finder, 60, 5000)).toBe(false);
  expect(framesOf(finder, 60, 16.7)).toBe(false);
  expect(finder.zoom).toBe(MIN_RELIEF_ZOOM);

  const slow = new ReliefZoomFinder(MAX_RELIEF_ZOOM);
  framesOf(slow, 60, 40);
  expect(slow.zoom).toBe(MAX_RELIEF_ZOOM);
});

test('only frames drawn in the last second are counted', () => {
  const frames = new FrameCounter();
  for (let now = 0; now < 2000; now += 100) frames.recordFrame(now);
  expect(frames.perSecond(1950)).toBe(10);
  expect(frames.perSecond(2500)).toBe(4);
  expect(frames.perSecond(5000)).toBe(0);
});
