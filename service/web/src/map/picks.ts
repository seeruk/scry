import { GROUND } from './camera';
import type { PickedBlock } from './renderer';

// Point is a point on the screen, measured from its middle in CSS pixels
export type Point = [right: number, down: number];

// SCREEN_MIDDLE is the point in the middle of the screen
export const SCREEN_MIDDLE: Point = [0, 0];

// isMiddle is whether a point is the middle of the screen
export function isMiddle([right, down]: Point): boolean {
  return right === 0 && down === 0;
}

// NEAR is how close a point has to be to where a block was picked, in CSS pixels, for the block to
// count as being at the point
const NEAR = 2;

// HEIGHT_EASING is how long an eased height takes to get about two thirds of the way to where it's
// going, in milliseconds
const HEIGHT_EASING = 70;

// Found is what was picked at a point on the screen, which is undefined if there was nothing there
export interface Found {
  at: Point;
  block: PickedBlock | undefined;
}

// heightNear gives the height of the surface that was found near a point, or sea level if nothing
// was there, or undefined if nothing was picked near it
export function heightNear(found: readonly Found[], [right, down]: Point): number | undefined {
  const near = found.find(({ at }) => Math.hypot(at[0] - right, at[1] - down) <= NEAR);
  if (!near) return undefined;
  return near.block?.surface ?? GROUND;
}

// easedHeight gives a height that's been eased from `from` towards `to` for `elapsed` milliseconds
export function easedHeight(from: number, to: number, elapsed: number): number {
  return to + (from - to) * Math.exp(-elapsed / HEIGHT_EASING);
}
