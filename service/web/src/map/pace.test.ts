import { expect, test } from 'vitest';
import { MAX_RELIEF_ZOOM, MIN_RELIEF_ZOOM } from './camera';
import { frameAim, FrameCounter, ReliefZoomFinder, ResolutionFinder, SETTLING_FRAMES } from './pace';

// framesOf records frames that each come `sinceLast` milliseconds after the last, aiming for each
// to take as long as at 60 frames a second unless `aim` says otherwise, and says whether any of
// them changed what the finder found
function framesOf(
  finder: ReliefZoomFinder | ResolutionFinder, count: number, sinceLast: number, aim = 1000 / 60,
): boolean {
  let changed = false;
  for (let i = 0; i < count; i++) changed = finder.recordFrame(sinceLast, aim) || changed;
  return changed;
}

test('blocks are drawn less far out once too many frames are late, and further out when none are', () => {
  const slow = new ReliefZoomFinder(2.5);
  expect(framesOf(slow, 60, 40)).toBe(true);
  expect(slow.zoom).toBeGreaterThan(2.5);

  const fast = new ReliefZoomFinder(2.5);
  expect(framesOf(fast, 60, 16.7)).toBe(true);
  expect(fast.zoom).toBeLessThan(2.5);
});

test('frames are aimed to come as often as the screen shows them, if that is less often', () => {
  // A screen that shows 30 frames a second, e.g. on a phone saving its battery
  expect(frameAim(60, 1000 / 30)).toBe(1000 / 30);
  // A screen that shows 120 frames a second
  expect(frameAim(60, 1000 / 120)).toBe(1000 / 60);
  expect(frameAim('screen', 1000 / 120)).toBe(1000 / 120);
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

test('full resolution is tried once no frames are late at half, and kept if few are late', () => {
  const finder = new ResolutionFinder('half');
  expect(framesOf(finder, 60, 30)).toBe(false);
  expect(finder.resolution).toBe('half');
  expect(framesOf(finder, 60, 16.7)).toBe(true);
  expect(finder.resolution).toBe('full');
  expect(framesOf(finder, SETTLING_FRAMES, 16.7) || framesOf(finder, 5, 30) || framesOf(finder, 55, 16.7)).toBe(false);
  expect(finder.resolution).toBe('full');
});

test("half resolution is gone back to if too many frames are late at full, and full isn't tried again", () => {
  const finder = new ResolutionFinder('full');
  expect(framesOf(finder, 60, 40)).toBe(true);
  expect(finder.resolution).toBe('half');
  expect(framesOf(finder, SETTLING_FRAMES + 60, 16.7)).toBe(false);
  expect(finder.resolution).toBe('half');
});

test('the first few frames at a new resolution are left out', () => {
  const finder = new ResolutionFinder('half');
  framesOf(finder, 60, 16.7);
  // Enough late frames to go back to half, if they counted
  expect(framesOf(finder, 7, 40) || framesOf(finder, SETTLING_FRAMES + 60, 16.7)).toBe(false);
  expect(finder.resolution).toBe('full');
});

test('restarting forgets the frames watched before', () => {
  const finder = new ResolutionFinder('full');
  framesOf(finder, 55, 40);
  finder.restart();
  expect(framesOf(finder, SETTLING_FRAMES + 60, 16.7)).toBe(false);
  expect(finder.resolution).toBe('full');
});

test('only frames drawn in the last second are counted', () => {
  const frames = new FrameCounter();
  for (let now = 0; now < 2000; now += 100) frames.recordFrame(now);
  expect(frames.perSecond(1950)).toBe(10);
  expect(frames.perSecond(2500)).toBe(4);
  expect(frames.perSecond(5000)).toBe(0);
});
