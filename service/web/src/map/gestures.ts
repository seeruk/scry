// GestureTarget is what a visitor's gestures move. Points are from the middle of the canvas, and
// everything's in CSS pixels.
export interface GestureTarget {
  pan(right: number, down: number): void;
  zoomBy(factor: number, right: number, down: number): void;
  // stepZoomBy zooms around the middle by a factor, easing there over a moment
  stepZoomBy(factor: number): void;
  // turnBy turns around a point, which is the same array for the whole of a turn, e.g. a drag, or
  // the time keys are held
  turnBy(radians: number, around: [right: number, down: number]): void;
  // turnToNextCorner turns clockwise on the screen to the next corner if `direction` is 1, or
  // anticlockwise if it's -1
  turnToNextCorner(direction: 1 | -1): void;
}

// ScreenPoint is where a pointer is, in CSS pixels from the top left of the window
interface ScreenPoint {
  x: number;
  y: number;
}

const KEY_ZOOM = 1.4;
const WHEEL_ZOOM = 0.002;
// Browsers send pinches on a trackpad as a wheel with Ctrl held, in much smaller steps
const PINCH_ZOOM = 0.01;
const LINE_HEIGHT = 16;
const TURN_SPEED = 0.006;
// How far two fingers twist around each other, in radians, before they start turning the map, so
// pinching to zoom doesn't turn it by accident
const TWIST_TO_TURN = 0.12;
// How fast held keys pan the map, in CSS pixels a second, and turn it, in radians a second. Shift
// makes panning `FAST_PAN` times faster.
const KEY_PAN_SPEED = 600;
const KEY_TURN_SPEED = 1.5;
const FAST_PAN = 3;
// The longest that one frame moves the map for, in seconds, so it doesn't jump after a slow frame
const LONGEST_STEP = 0.1;
// The furthest a finger or the mouse can move, in CSS pixels, and the longest it can press for, in
// milliseconds, for its press to be a tap
const TAP_MOVE = 10;
const TAP_TIME = 500;

// Which way each held key pans the map, as a direction on the screen, by the key's code
const PAN_KEYS = new Map<string, [right: number, down: number]>([
  ['KeyW', [0, 1]], ['ArrowUp', [0, 1]],
  ['KeyA', [1, 0]], ['ArrowLeft', [1, 0]],
  ['KeyS', [0, -1]], ['ArrowDown', [0, -1]],
  ['KeyD', [-1, 0]], ['ArrowRight', [-1, 0]],
]);
// Which way each held key turns the map: clockwise on the screen for 1, or anticlockwise for -1.
// With Shift, each press turns it to the next corner that way instead.
const TURN_KEYS = new Map<string, 1 | -1>([['KeyQ', -1], ['KeyE', 1]]);
const FAST_KEYS = new Set(['ShiftLeft', 'ShiftRight']);
// How much each press of a key zooms in, by the character it types, as that's on different keys in
// different layouts
const ZOOM_KEYS = new Map([['+', KEY_ZOOM], ['=', KEY_ZOOM], ['-', 1 / KEY_ZOOM]]);

// listenForGestures moves the target as a visitor drags, scrolls, or pinches on the canvas, or
// presses keys anywhere on the page
export function listenForGestures(canvas: HTMLCanvasElement, target: GestureTarget) {
  listenForPointers(canvas, target);
  listenForKeys(target);

  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const distance = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * LINE_HEIGHT : event.deltaY;
    const speed = event.ctrlKey ? PINCH_ZOOM : WHEEL_ZOOM;
    target.zoomBy(Math.exp(-distance * speed), ...fromMiddle(canvas, event.clientX, event.clientY));
  }, { passive: false });
}

// cornerTurn gives which way a key turns the map to the next corner, if it does: clockwise on the
// screen for 1, or anticlockwise for -1
export function cornerTurn({ code, shiftKey }: Pick<KeyboardEvent, 'code' | 'shiftKey'>): 1 | -1 | undefined {
  return shiftKey ? TURN_KEYS.get(code) : undefined;
}

// HeldKeys is which of the keys that move the map are held down, by their codes
export class HeldKeys {
  private readonly held = new Set<string>();
  // turningAround is the middle of the canvas, as a new array each time keys that turn the map are
  // held
  private turningAround: [right: number, down: number] | undefined;

  // tracks gives whether a key moves the map while it's held, or speeds it up
  static tracks(code: string): boolean {
    return PAN_KEYS.has(code) || TURN_KEYS.has(code) || FAST_KEYS.has(code);
  }

  press(code: string) {
    if (HeldKeys.tracks(code)) this.held.add(code);
  }

  release(code: string) {
    this.held.delete(code);
    if (![...this.held].some(held => TURN_KEYS.has(held))) this.turningAround = undefined;
  }

  releaseAll() {
    this.held.clear();
    this.turningAround = undefined;
  }

  // isMoving gives whether any key that pans or turns the map is held
  isMoving(): boolean {
    return [...this.held].some(code => PAN_KEYS.has(code) || TURN_KEYS.has(code));
  }

  // moveBy pans and turns the target as far as the held keys move it in some seconds. Panning
  // diagonally is as fast as panning straight.
  moveBy(target: GestureTarget, seconds: number) {
    let right = 0, down = 0, turn = 0;
    for (const code of this.held) {
      const [keyRight, keyDown] = PAN_KEYS.get(code) ?? [0, 0];
      right += keyRight;
      down += keyDown;
      turn += TURN_KEYS.get(code) ?? 0;
    }
    const length = Math.hypot(right, down);
    if (length > 0) {
      const fast = [...this.held].some(code => FAST_KEYS.has(code));
      const distance = KEY_PAN_SPEED * (fast ? FAST_PAN : 1) * seconds;
      target.pan(right / length * distance, down / length * distance);
    }
    if (turn === 0) return;
    this.turningAround ??= [0, 0];
    target.turnBy(Math.sign(turn) * KEY_TURN_SPEED * seconds, this.turningAround);
  }
}

// FingerTwist is how far two fingers have twisted around each other since they touched the screen,
// and whether that's far enough to be turning the map
export class FingerTwist {
  private twisted = 0;
  private turning = false;

  // twistBy adds to how far the fingers have twisted, clockwise on the screen, and returns how far
  // that turns the map. Nothing turns it until they've twisted by `TWIST_TO_TURN`, then they turn
  // it as far as they twist, without catching up on what they twisted before.
  twistBy(radians: number): number {
    if (this.turning) return radians;
    this.twisted += radians;
    this.turning = Math.abs(this.twisted) >= TWIST_TO_TURN;
    return 0;
  }

  isTurning(): boolean {
    return this.turning;
  }

  // forget starts again from no twist, for when fingers touch the screen or leave it
  forget() {
    this.twisted = 0;
    this.turning = false;
  }
}

// Held keys move the map on each frame until they're let go, and keys that turn it to the next
// corner do so once for each press, not again as they're held. A key pressed with Ctrl, Alt, or Cmd
// is left to the browser, and lets go of every held key, as a Mac doesn't say when keys are let go
// while Cmd is held.
function listenForKeys(target: GestureTarget) {
  const keys = new HeldKeys();
  let frame: number | undefined;
  let last = 0;
  const moveOnFrame = (now: number) => {
    keys.moveBy(target, Math.min(LONGEST_STEP, Math.max(0, now - last) / 1000));
    last = now;
    frame = keys.isMoving() ? requestAnimationFrame(moveOnFrame) : undefined;
  };

  addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      keys.releaseAll();
      return;
    }
    if (isTyping(event.target)) return;
    const zoom = ZOOM_KEYS.get(event.key);
    if (zoom) {
      event.preventDefault();
      target.stepZoomBy(zoom);
      return;
    }
    const corner = cornerTurn(event);
    if (corner) {
      event.preventDefault();
      if (!event.repeat) target.turnToNextCorner(corner);
      return;
    }
    if (!HeldKeys.tracks(event.code)) return;
    if (!FAST_KEYS.has(event.code)) event.preventDefault();
    keys.press(event.code);
    if (frame === undefined && keys.isMoving()) {
      last = performance.now();
      frame = requestAnimationFrame(moveOnFrame);
    }
  });
  addEventListener('keyup', event => keys.release(event.code));
  addEventListener('blur', () => keys.releaseAll());
}

// Whether a key's being pressed in something that it types into, or picks with
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName);
}

// One pointer pans, or turns with Shift or the right button held, around where it started turning.
// Two pan and zoom, and turn around the middle of the canvas once they've twisted far enough.
function listenForPointers(canvas: HTMLCanvasElement, target: GestureTarget) {
  const pointers = new Map<number, ScreenPoint>();
  const twist = new FingerTwist();
  let turningAround: [right: number, down: number] | undefined;

  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    twist.forget();
    turningAround = undefined;
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    canvas.addEventListener(type, event => {
      pointers.delete(event.pointerId);
      twist.forget();
      turningAround = undefined;
    });
  }
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  canvas.addEventListener('pointermove', event => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const after = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, after);
    const right = after.x - before.x, down = after.y - before.y;

    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      // Each finger's moves come separately, so each moves what's between them half as far
      target.pan(right / 2, down / 2);
      const apart = Math.hypot(before.x - other.x, before.y - other.y);
      const factor = apart > 0 ? Math.hypot(after.x - other.x, after.y - other.y) / apart : 1;
      const between = fromMiddle(canvas, (after.x + other.x) / 2, (after.y + other.y) / 2);
      if (factor > 0) target.zoomBy(factor, ...between);
      const turn = twist.twistBy(twistOf(other, before, after));
      if (!twist.isTurning()) return;
      turningAround ??= [0, 0];
      target.turnBy(turn, turningAround);
    } else if (event.shiftKey || event.buttons & 2) {
      turningAround ??= fromMiddle(canvas, before.x, before.y);
      target.turnBy(-right * TURN_SPEED, turningAround);
    } else {
      turningAround = undefined;
      target.pan(right, down);
    }
  });
}

// listenForPointing follows a mouse or pen over the canvas, giving where it is from the canvas's
// middle as it moves, and undefined when it leaves. Fingers aren't followed, as they only touch
// the screen to move the map.
export function listenForPointing(
  canvas: HTMLCanvasElement, follow: (pointer: [right: number, down: number] | undefined) => void,
) {
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') follow(fromMiddle(canvas, event.clientX, event.clientY));
  });
  canvas.addEventListener('pointerleave', () => follow(undefined));
}

// listenForTaps gives where a finger taps the canvas, or the mouse's main button clicks it, from the
// canvas's middle, and whether it was a finger
export function listenForTaps(
  canvas: HTMLCanvasElement, tap: (at: [right: number, down: number], finger: boolean) => void,
) {
  const taps = new Taps();
  canvas.addEventListener('pointerdown', event => {
    if (event.button === 0) taps.down(event.pointerId, event, event.timeStamp);
  });
  canvas.addEventListener('pointermove', event => taps.move(event.pointerId, event));
  canvas.addEventListener('pointerup', event => {
    if (!taps.up(event.pointerId, event.timeStamp)) return;
    tap(fromMiddle(canvas, event.clientX, event.clientY), event.pointerType === 'touch');
  });
  canvas.addEventListener('pointercancel', event => taps.forget(event.pointerId));
}

// Taps finds which presses are taps: a quick press by one finger, or by the mouse, that doesn't move
// far, with nothing else pressing while it does
export class Taps {
  private readonly pressing = new Set<number>();
  // tapping is the press that's a tap so far, if there is one, with where and when it started
  private tapping: { id: number; from: ScreenPoint; at: number } | undefined;

  down(id: number, { clientX, clientY }: { clientX: number; clientY: number }, time: number) {
    this.pressing.add(id);
    this.tapping = this.pressing.size === 1 ? { id, from: { x: clientX, y: clientY }, at: time } : undefined;
  }

  move(id: number, { clientX, clientY }: { clientX: number; clientY: number }) {
    const { tapping } = this;
    if (tapping?.id !== id) return;
    if (Math.hypot(clientX - tapping.from.x, clientY - tapping.from.y) > TAP_MOVE) this.tapping = undefined;
  }

  // up gives whether a press that's ended was a tap
  up(id: number, time: number): boolean {
    const tapped = this.tapping?.id === id && time - this.tapping.at <= TAP_TIME;
    this.forget(id);
    return tapped;
  }

  // forget forgets a press, e.g. once the browser's taken it over to scroll
  forget(id: number) {
    this.pressing.delete(id);
    if (this.tapping?.id === id) this.tapping = undefined;
  }
}

// twistOf gives how far a finger's move twists it around another finger, clockwise on the screen,
// in radians from -π to π
export function twistOf(other: ScreenPoint, before: ScreenPoint, after: ScreenPoint): number {
  const turned = Math.atan2(after.y - other.y, after.x - other.x) - Math.atan2(before.y - other.y, before.x - other.x);
  return Math.atan2(Math.sin(turned), Math.cos(turned));
}

function fromMiddle(canvas: HTMLCanvasElement, x: number, y: number): [right: number, down: number] {
  const box = canvas.getBoundingClientRect();
  return [x - box.left - box.width / 2, y - box.top - box.height / 2];
}
