import type { ClockTime } from './clocks';

// WorldStatus is what's live on a world's server, as the service gives it
export interface WorldStatus {
  // online is whether the server's running
  online: boolean;
  clocks: ClockTime[];
  // players is who's playing, which is undefined if players aren't shown, or the server's offline
  players?: PlayerStatus[];
}

// PlayerStatus is a player who can be shown
export interface PlayerStatus {
  // id is their UUID
  id: string;
  name: string;
  // colour is the colour that the game's locator bar shows them in, e.g. `#33d6b4`
  colour: string;
  // face is which of the world's faces they're drawn with, which is undefined if there's none
  face?: string;
  // place is where they are, which is undefined if they can't be shown on a map
  place?: PlayerPlace;
  // stats is how they're doing, by name, e.g. `health`, which is undefined if it isn't shown
  stats?: Partial<Record<string, number>>;
}

// PlayerPlace is where a player's feet are, in a dimension, e.g. `minecraft:overworld`
export interface PlayerPlace {
  dimension: string;
  x: number;
  y: number;
  z: number;
}

// faceAddress gives the address of one of a world's faces
export function faceAddress(world: string, face: string): string {
  return `/worlds/${encodeURIComponent(world)}/faces/${encodeURIComponent(face)}`;
}
