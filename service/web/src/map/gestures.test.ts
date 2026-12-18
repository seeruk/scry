import { expect, test } from 'vitest';
import { cornerTurn, FingerTwist, type GestureTarget, HeldKeys, Taps, twistOf } from './gestures';

interface Moved {
  right: number;
  down: number;
  turned: number;
}

// recorder gives a target that adds up how far it's panned and turned in `total`
function recorder(): { total: Moved; target: GestureTarget } {
  const total = { right: 0, down: 0, turned: 0 };
  const target: GestureTarget = {
    pan: (right, down) => Object.assign(total, { right: total.right + right, down: total.down + down }),
    zoomBy: () => {},
    stepZoomBy: () => {},
    turnBy: radians => Object.assign(total, { turned: total.turned + radians }),
    turnToNextCorner: () => {},
  };
  return { total, target };
}

// movedBy gives how far the map's panned and turned while the keys are held for a second, pressed
// in the order they're given
function movedBy(...codes: string[]): Moved {
  const { total, target } = recorder();
  const keys = new HeldKeys();
  for (const code of codes) keys.press(code);
  keys.moveBy(target, 0.5);
  keys.moveBy(target, 0.5);
  return total;
}

test('held keys pan and turn for as long as they are held, and no longer', () => {
  const { total, target } = recorder();
  const keys = new HeldKeys();
  keys.press('KeyD');
  keys.press('KeyE');
  keys.moveBy(target, 1);
  expect(total.right).toBeLessThan(0);
  expect(total.turned).toBeGreaterThan(0);
  expect(keys.isMoving()).toBe(true);

  const afterASecond = { ...total };
  keys.release('KeyD');
  keys.release('KeyE');
  keys.moveBy(target, 1);
  expect(total).toEqual(afterASecond);
  expect(keys.isMoving()).toBe(false);
});

test('WASD and the arrow keys pan the same way', () => {
  const pairs = [['KeyW', 'ArrowUp'], ['KeyA', 'ArrowLeft'], ['KeyS', 'ArrowDown'], ['KeyD', 'ArrowRight']];
  for (const [letter, arrow] of pairs) {
    expect(movedBy(letter!)).toEqual(movedBy(arrow!));
  }
});

test('holding the turn keys is one turn around the middle, until they are all let go', () => {
  const turns: [right: number, down: number][] = [];
  const target = { ...recorder().target, turnBy: (_: number, around: [number, number]) => void turns.push(around) };
  const keys = new HeldKeys();
  keys.press('KeyQ');
  keys.moveBy(target, 0.1);
  keys.press('KeyE');
  keys.release('KeyQ');
  keys.moveBy(target, 0.1);
  keys.release('KeyE');
  keys.press('KeyQ');
  keys.moveBy(target, 0.1);
  expect(turns[0]).toEqual([0, 0]);
  expect(turns[1]).toBe(turns[0]);
  expect(turns[2]).toEqual([0, 0]);
  expect(turns[2]).not.toBe(turns[0]);
});

test('Q and E turn opposite ways', () => {
  expect(movedBy('KeyQ').turned).toBeCloseTo(-movedBy('KeyE').turned);
});

test('Q and E with Shift turn to the next corner, opposite ways', () => {
  expect(cornerTurn({ code: 'KeyQ', shiftKey: true })).toBe(-1);
  expect(cornerTurn({ code: 'KeyE', shiftKey: true })).toBe(1);
  expect(cornerTurn({ code: 'KeyQ', shiftKey: false })).toBeUndefined();
  expect(cornerTurn({ code: 'KeyW', shiftKey: true })).toBeUndefined();
});

test("panning diagonally isn't any faster", () => {
  const diagonal = movedBy('KeyA', 'KeyW');
  expect(Math.hypot(diagonal.right, diagonal.down)).toBeCloseTo(movedBy('KeyW').down);
});

test('holding Shift pans faster, but turns at the same speed', () => {
  expect(movedBy('ShiftLeft', 'KeyW').down).toBeGreaterThan(movedBy('KeyW').down);
  expect(movedBy('ShiftRight', 'KeyQ').turned).toBeCloseTo(movedBy('KeyQ').turned);
});

test('releasing every key stops the map', () => {
  const keys = new HeldKeys();
  keys.press('KeyW');
  keys.press('KeyQ');
  keys.releaseAll();
  expect(keys.isMoving()).toBe(false);
});

test('only keys that move the map, or speed it up, are kept track of', () => {
  expect(HeldKeys.tracks('KeyX')).toBe(false);
  expect(HeldKeys.tracks('ShiftLeft')).toBe(true);
  expect(HeldKeys.tracks('KeyQ')).toBe(true);
});

test('a finger moving clockwise around another twists them clockwise, even across the left', () => {
  const other = { x: 0, y: 0 };
  expect(twistOf(other, { x: 10, y: 0 }, { x: 10, y: 1 })).toBeGreaterThan(0);
  expect(twistOf(other, { x: 10, y: 1 }, { x: 10, y: 0 })).toBeLessThan(0);
  // Straight left of the other finger is where the angle goes from π to -π
  expect(twistOf(other, { x: -10, y: 1 }, { x: -10, y: -1 })).toBeCloseTo(0.2, 2);
});

test("fingers only turn the map once they've twisted far enough, then turn it as they twist", () => {
  const twist = new FingerTwist();
  expect(twist.twistBy(0.1)).toBe(0);
  expect(twist.twistBy(-0.05)).toBe(0);
  expect(twist.isTurning()).toBe(false);

  expect(twist.twistBy(0.3)).toBe(0);
  expect(twist.isTurning()).toBe(true);
  expect(twist.twistBy(-0.02)).toBe(-0.02);
});

test('fingers that touch or leave the screen start their twist again', () => {
  const twist = new FingerTwist();
  twist.twistBy(0.1);
  twist.forget();
  expect(twist.twistBy(0.1)).toBe(0);
  expect(twist.isTurning()).toBe(false);
});

const point = (clientX: number, clientY: number) => ({ clientX, clientY });

test("a quick touch that doesn't move far is a tap", () => {
  const taps = new Taps();
  taps.touchDown(1, point(100, 100), 0);
  taps.touchMove(1, point(105, 103));
  expect(taps.touchUp(1, 200)).toBe(true);
});

test("a touch that moves the map, or lasts too long, isn't a tap", () => {
  const taps = new Taps();
  taps.touchDown(1, point(100, 100), 0);
  taps.touchMove(1, point(120, 100));
  expect(taps.touchUp(1, 200)).toBe(false);
  taps.touchDown(2, point(100, 100), 1000);
  expect(taps.touchUp(2, 2000)).toBe(false);
});

test("neither finger of a pinch taps, even if one's let go first", () => {
  const taps = new Taps();
  taps.touchDown(1, point(100, 100), 0);
  taps.touchDown(2, point(200, 200), 10);
  expect(taps.touchUp(2, 100)).toBe(false);
  expect(taps.touchUp(1, 150)).toBe(false);
});
