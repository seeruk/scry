import { clamp, MAX_RELIEF_ZOOM, MIN_RELIEF_ZOOM } from './camera';
import type { FrameRate, Resolution } from './settings';

// How many frames are watched before the relief zoom or the resolution's changed, and how many of
// them can be late
const FRAMES_WATCHED = 60;
const MOST_LATE = 6;

// A frame is late if it comes this many times later than it should
const LATE = 1.5;

// How many frames are left out once the resolution changes, or starts being found again, as the
// first few after a change are slower, e.g. while what's drawn into is made again
export const SETTLING_FRAMES = 10;

// How long the map has to go without moving to be still, in milliseconds. Frames that come any
// later than this came after it was still, so they aren't timed.
export const STILL = 250;

// How many frames the screen's pace is measured over
const SCREEN_FRAMES = 10;

// How much earlier than the frame rate a frame can be drawn, in milliseconds, as frames don't come
// exactly on time
const EARLY_FRAME = 4;

// How much the relief zoom's moved in when too many frames are late, and out when none are. It's
// moved in faster, so a slow device isn't slow for long.
const MOVE_IN = 1.2;
const MOVE_OUT = 1.05;

// LateFrames counts how many frames are late, in runs of `FRAMES_WATCHED`
class LateFrames {
  private frames = 0;
  private late = 0;
  // settling is how many more frames to leave out before the run starts
  private settling = 0;

  // restart starts a new run, once `settling` more frames have been left out
  restart(settling: number) {
    this.frames = 0;
    this.late = 0;
    this.settling = settling;
  }

  // recordFrame records how long it's been since the last frame, which is late if it's well over
  // `aim`, both in milliseconds. At the end of each run, it gives how many in the run were late.
  recordFrame(sinceLast: number, aim: number): number | undefined {
    if (sinceLast > STILL) return undefined;
    if (this.settling > 0) {
      this.settling--;
      return undefined;
    }
    this.frames++;
    if (sinceLast > aim * LATE) this.late++;
    if (this.frames < FRAMES_WATCHED) return undefined;

    const late = this.late;
    this.frames = 0;
    this.late = 0;
    return late;
  }
}

// ReliefZoomFinder finds how far out blocks can be drawn on the device, by how often frames are
// late while the camera's tipping over, near where it switches to reliefs
export class ReliefZoomFinder {
  private readonly frames = new LateFrames();

  // `zoom` is the relief zoom to start from
  constructor(public zoom: number) {}

  // recordFrame records how long it's been since the last frame, aiming for each to take `aim` at
  // most, both in milliseconds. Once enough have been watched, it moves the zoom in if too many
  // were late, or out if none were, and says whether it did.
  recordFrame(sinceLast: number, aim: number): boolean {
    const late = this.frames.recordFrame(sinceLast, aim);
    if (late === undefined) return false;

    const was = this.zoom;
    if (late > MOST_LATE) this.zoom = Math.min(this.zoom * MOVE_IN, MAX_RELIEF_ZOOM);
    else if (late === 0) this.zoom = clamp(this.zoom / MOVE_OUT, MIN_RELIEF_ZOOM, MAX_RELIEF_ZOOM);
    return this.zoom !== was;
  }
}

// ResolutionFinder finds whether blocks can be drawn at full resolution on the device, by how often
// frames are late at each. Once it's gone back to half, it stays there, so it doesn't keep
// switching on a device that's only just too slow for full. Each resolution is judged only by
// frames drawn at it, once they've settled.
export class ResolutionFinder {
  private readonly frames = new LateFrames();
  private tooSlowForFull = false;

  // `resolution` is the resolution to start from
  constructor(public resolution: Resolution) {}

  // restart forgets the frames watched so far, as they may have been drawn at another resolution
  // (e.g. before finding it was turned back on), and leaves out the next few
  restart() {
    this.frames.restart(SETTLING_FRAMES);
  }

  // recordFrame records how long it's been since the last frame, aiming for each to take `aim` at
  // most, both in milliseconds. Once enough have been watched, it moves to full resolution if none
  // were late, or to half if too many were, and says whether it did.
  recordFrame(sinceLast: number, aim: number): boolean {
    const late = this.frames.recordFrame(sinceLast, aim);
    if (late === undefined) return false;

    if (this.resolution === 'half' && late === 0 && !this.tooSlowForFull) {
      this.resolution = 'full';
      this.restart();
      return true;
    }
    if (this.resolution === 'full' && late > MOST_LATE) {
      this.resolution = 'half';
      this.tooSlowForFull = true;
      this.restart();
      return true;
    }
    return false;
  }
}

// frameAim gives how long each frame should take at most, in milliseconds, aiming for `frameRate`
// frames a second, or as many as the screen shows if that's fewer, where it shows each for
// `screenFrame` milliseconds
export function frameAim(frameRate: FrameRate, screenFrame: number): number {
  return Math.max(leastFrameTime(frameRate), screenFrame);
}

// leastFrameTime gives the least time between frames at a frame rate, in milliseconds. It's none
// for `screen`, as frames can't come more often than the screen shows them anyway.
export function leastFrameTime(frameRate: FrameRate): number {
  return frameRate === 'screen' ? 0 : 1000 / frameRate;
}

// isDueToDraw gives whether it's long enough since the last frame was drawn, `sinceLast`
// milliseconds ago, to draw another at `frameRate`
export function isDueToDraw(sinceLast: number, frameRate: FrameRate): boolean {
  return sinceLast >= leastFrameTime(frameRate) - EARLY_FRAME;
}

// drawnFrameRate gives how many frames a second are drawn at `frameRate`, where the screen shows
// each frame for `screenFrame` milliseconds. Frames can only be drawn when the screen shows a new
// one, so each is drawn on the first of the screen's frames where it's due, e.g. on every other
// one at 60 frames a second on a screen that shows 144, which is 72 frames a second.
export function drawnFrameRate(frameRate: FrameRate, screenFrame: number): number {
  let screenFrames = 1;
  while (!isDueToDraw(screenFrames * screenFrame, frameRate)) screenFrames++;
  return Math.round(1000 / (screenFrames * screenFrame));
}

// measureScreenFrame finds how long the screen shows each frame for, in milliseconds, from a few
// frames with nothing drawn
export async function measureScreenFrame(): Promise<number | undefined> {
  const times: number[] = [];
  for (let i = 0; i <= SCREEN_FRAMES; i++) times.push(await new Promise<number>(requestAnimationFrame));
  return screenFrameOf(times);
}

// screenFrameOf finds how long the screen shows each frame for, in milliseconds, from when a few
// frames came. Browsers round the times (e.g. to a tenth of a millisecond), so it's the average of
// the times between frames that are close to the middle one, which leaves out frames that came late
// as the page was busy. It's undefined if they're too slow to be the screen's, e.g. while the page
// is in the background, or if they came all at once.
export function screenFrameOf(times: number[]): number | undefined {
  const between = times.slice(1).map((time, i) => time - times[i]!).sort((a, b) => a - b);
  const middle = between[Math.floor(between.length / 2)]!;
  if (middle <= 0 || middle >= STILL) return undefined;

  const close = between.filter(time => Math.abs(time - middle) < middle / 4);
  return close.reduce((sum, time) => sum + time, 0) / close.length;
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
