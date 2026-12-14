// GestureTarget is what a visitor's gestures move. Points are from the middle of the canvas, and
// everything's in CSS pixels.
export interface GestureTarget {
  pan(right: number, down: number): void;
  zoomBy(factor: number, right: number, down: number): void;
  turnBy(radians: number): void;
}

const KEY_STEP = 100;
const KEY_ZOOM = 1.4;
const WHEEL_ZOOM = 0.002;
// Browsers send pinches on a trackpad as a wheel with Ctrl held, in much smaller steps
const PINCH_ZOOM = 0.01;
const LINE_HEIGHT = 16;
const TURN_SPEED = 0.006;

const keys: Record<string, (target: GestureTarget) => void> = {
  ArrowLeft: target => target.pan(KEY_STEP, 0),
  ArrowRight: target => target.pan(-KEY_STEP, 0),
  ArrowUp: target => target.pan(0, KEY_STEP),
  ArrowDown: target => target.pan(0, -KEY_STEP),
  '+': target => target.zoomBy(KEY_ZOOM, 0, 0),
  '=': target => target.zoomBy(KEY_ZOOM, 0, 0),
  '-': target => target.zoomBy(1 / KEY_ZOOM, 0, 0),
};

// listenForGestures moves the target as a visitor drags, scrolls, pinches, or presses keys on the
// canvas
export function listenForGestures(canvas: HTMLCanvasElement, target: GestureTarget) {
  listenForPointers(canvas, target);

  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const distance = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * LINE_HEIGHT : event.deltaY;
    const speed = event.ctrlKey ? PINCH_ZOOM : WHEEL_ZOOM;
    target.zoomBy(Math.exp(-distance * speed), ...fromMiddle(canvas, event.clientX, event.clientY));
  }, { passive: false });

  canvas.addEventListener('keydown', event => {
    const press = keys[event.key];
    if (!press || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    press(target);
  });
}

// One pointer pans, or turns with Shift or the right button held, and two also zoom
function listenForPointers(canvas: HTMLCanvasElement, target: GestureTarget) {
  const pointers = new Map<number, { x: number; y: number }>();

  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    canvas.addEventListener(type, event => pointers.delete(event.pointerId));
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
      if (factor > 0) {
        target.zoomBy(factor, ...fromMiddle(canvas, (after.x + other.x) / 2, (after.y + other.y) / 2));
      }
    } else if (event.shiftKey || event.buttons & 2) {
      target.turnBy(-right * TURN_SPEED);
    } else {
      target.pan(right, down);
    }
  });
}

function fromMiddle(canvas: HTMLCanvasElement, x: number, y: number): [right: number, down: number] {
  const box = canvas.getBoundingClientRect();
  return [x - box.left - box.width / 2, y - box.top - box.height / 2];
}
