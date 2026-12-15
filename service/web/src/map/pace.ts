import { clamp, MAX_RELIEF_ZOOM, MIN_RELIEF_ZOOM } from './camera';
import type { FrameRate } from './settings';

// How many frames are watched before the relief zoom's moved, and how many of them can be late
const FRAMES_WATCHED = 60;
const MOST_LATE = 6;

// A frame is late if it comes this many times later than it should
const LATE = 1.5;

// How long the map has to go without moving to be still, in milliseconds. Frames that come any
// later than this came after it was still, so they aren't timed.
export const STILL = 250;

// How many frames the screen's pace is measured over
const SCREEN_FRAMES = 10;

// How much the relief zoom's moved in when too many frames are late, and out when none are. It's
// moved in faster, so a slow device isn't slow for long.
const MOVE_IN = 1.2;
const MOVE_OUT = 1.05;

// ReliefZoomFinder finds how far out blocks can be drawn on the device, by how often frames are
// late while the camera's tipping over, near where it switches to reliefs
export class ReliefZoomFinder {
  // screenFrame is how long the screen shows each frame for, in milliseconds
  screenFrame = 1000 / 60;
  private frames = 0;
  private late = 0;

  // `zoom` is the relief zoom to start from
  constructor(public zoom: number) {}

  // recordFrame records how long it's been since the last frame, in milliseconds, aiming for
  // `frameRate` frames a second, or as many as the screen shows if that's fewer. Once enough have
  // been watched, it moves the zoom in if too many were late, or out if none were, and says
  // whether it did.
  recordFrame(sinceLast: number, frameRate: FrameRate): boolean {
    if (sinceLast > STILL) return false;
    this.frames++;
    if (sinceLast > Math.max(leastFrameTime(frameRate), this.screenFrame) * LATE) this.late++;
    if (this.frames < FRAMES_WATCHED) return false;

    const was = this.zoom;
    if (this.late > MOST_LATE) this.zoom = Math.min(this.zoom * MOVE_IN, MAX_RELIEF_ZOOM);
    else if (this.late === 0) this.zoom = clamp(this.zoom / MOVE_OUT, MIN_RELIEF_ZOOM, MAX_RELIEF_ZOOM);
    this.frames = 0;
    this.late = 0;
    return this.zoom !== was;
  }
}

// leastFrameTime gives the least time between frames at a frame rate, in milliseconds. It's none
// for `screen`, as frames can't come more often than the screen shows them anyway.
export function leastFrameTime(frameRate: FrameRate): number {
  return frameRate === 'screen' ? 0 : 1000 / frameRate;
}

// measureScreenFrame finds how long the screen shows each frame for, in milliseconds, from the
// middle of a few frames with nothing drawn. It's undefined if they're too slow to be the screen's,
// e.g. while the page is in the background.
export async function measureScreenFrame(): Promise<number | undefined> {
  const times: number[] = [];
  for (let i = 0; i <= SCREEN_FRAMES; i++) times.push(await new Promise<number>(requestAnimationFrame));
  const between = times.slice(1).map((time, i) => time - times[i]!).sort((a, b) => a - b);
  const middle = between[Math.floor(between.length / 2)]!;
  return middle < STILL ? middle : undefined;
}

// FrameCounter counts how many frames have been drawn in the last second
export class FrameCounter {
  // times are when each frame in the last second was drawn, in milliseconds
  private times: number[] = [];

  // recordFrame records that a frame was drawn at `now`, in milliseconds
  recordFrame(now: number) {
    this.times = this.times.filter(time => time > now - 1000);
    this.times.push(now);
  }

  // perSecond gives how many frames were drawn in the second before `now`, which is in milliseconds
  perSecond(now: number): number {
    return this.times.filter(time => time > now - 1000).length;
  }
}
