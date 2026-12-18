import { clamp } from './camera';
import type { PlayerPlace, PlayerStatus } from './status';

// How far a player can go between statuses before they're drawn jumping there, in blocks
const MOST_GLIDED = 32;

// The shortest and longest a glide can take, in milliseconds
const SHORTEST_GLIDE = 250;
const LONGEST_GLIDE = 2000;

// Glide is a player going from one place to another, starting at `start` and taking `time`, both
// in milliseconds
interface Glide {
  from: PlayerPlace;
  to: PlayerPlace;
  start: number;
  time: number;
}

// Glides keeps where players are drawn, gliding each from where they were drawn to where they are
// over the time between statuses, so they're drawn a status behind
export class Glides {
  private glides = new Map<string, Glide>();
  // lastSet is when players were last set, in milliseconds
  private lastSet: number | undefined;

  // set starts each player gliding from where they're drawn at `now`, in milliseconds, to where
  // they are, and forgets those without a place. One that's gone too far, or to another dimension,
  // or that wasn't drawn, is drawn there straight away.
  set(players: readonly PlayerStatus[], now: number) {
    const time = this.lastSet === undefined ? 0 : clamp(now - this.lastSet, SHORTEST_GLIDE, LONGEST_GLIDE);
    this.lastSet = now;
    const glides = new Map<string, Glide>();
    for (const { id, place } of players) {
      if (!place) continue;
      const from = this.placeAt(id, now);
      const glided = from && isNear(from, place);
      glides.set(id, { from: glided ? from : place, to: place, start: now, time: glided ? time : 0 });
    }
    this.glides = glides;
  }

  // placeAt gives where a player's drawn at `now`, in milliseconds, which is undefined if they
  // have no place
  placeAt(id: string, now: number): PlayerPlace | undefined {
    const glide = this.glides.get(id);
    if (!glide) return undefined;
    const { from, to, start, time } = glide;
    const done = time === 0 ? 1 : clamp((now - start) / time, 0, 1);
    return {
      dimension: to.dimension,
      x: from.x + (to.x - from.x) * done,
      y: from.y + (to.y - from.y) * done,
      z: from.z + (to.z - from.z) * done,
    };
  }

  // isGliding is whether any player's still gliding at `now`, in milliseconds
  isGliding(now: number): boolean {
    return [...this.glides.values()].some(({ from, to, start, time }) => now < start + time && !isSamePlace(from, to));
  }
}

function isSamePlace(a: PlayerPlace, b: PlayerPlace): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

// isNear is whether a player can glide from one place to another
function isNear(from: PlayerPlace, to: PlayerPlace): boolean {
  return from.dimension === to.dimension && Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) <= MOST_GLIDED;
}
