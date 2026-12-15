// Colour is red, green, and blue, from 0 to 1
export type Colour = readonly [number, number, number];

// Lighting is how a map's lit, as the service lists it. Lists from older connectors don't have it.
export interface Lighting {
  // block_light_colour is the colour of light from blocks, e.g. torches, as `#rrggbb`
  block_light_colour: string;
  // day is how daylight changes over a day, which dimensions with no day or night don't have
  day?: Day;
}

// Day is how daylight changes over the ticks of a day, sampled at even steps from its start
export interface Day {
  // clock is the ID of the clock that the day follows, e.g. `minecraft:overworld`
  clock: string;
  // ticks is how long a day is
  ticks: number;
  // strengths has daylight's strength at each sample, from 0 to 1
  strengths: number[];
  // colours has daylight's colour at each sample, as `#rrggbb`
  colours: string[];
}

// Light is how a map's lit at a moment, which is what everything's drawn with
export interface Light {
  // daylight is daylight's colour, made darker by how weak it is
  daylight: Colour;
  blockLight: Colour;
  // sky is how much daylight comes from a sky, from 0 to 1, so it's less under what's above. With
  // none, everything's in full daylight, so nothing casts a shadow, as in the game.
  sky: number;
}

// PinnedTime is a time of day that's kept to, whatever the time is on the server
export type PinnedTime = 'day' | 'night';

// Daylight is lifted to start from this strength, rather than 0, so the map can still be seen at
// night
const LEAST_DAYLIGHT = 0.6;

// How much of daylight's colour is kept, as the game's night is too blue to see the map's colours
const DAYLIGHT_TINT = 0.5;

// The colour of light from blocks in lists from connectors that didn't send it, which is the game's
const BLOCK_LIGHT_COLOUR = '#ffd88c';

const WHITE: Colour = [1, 1, 1];

// lightAt gives how a map's lit at a tick of its day. A map with no day is always in full daylight,
// and has no sky.
export function lightAt(lighting: Lighting | undefined, ticks: number): Light {
  const blockLight = colourOf(lighting?.block_light_colour ?? BLOCK_LIGHT_COLOUR);
  const day = lighting?.day;
  if (!day) return { daylight: WHITE, blockLight, sky: 0 };

  // Between two samples, it's part of the way from one to the next
  const samples = day.strengths.length;
  const at = (ticks / day.ticks % 1 + 1) % 1 * samples;
  const before = Math.floor(at) % samples, after = (before + 1) % samples, part = at - Math.floor(at);
  const strength = mix(day.strengths[before]!, day.strengths[after]!, part);
  const tint = mixColours(colourOf(day.colours[before]!), colourOf(day.colours[after]!), part);
  const colour = mixColours(WHITE, tint, DAYLIGHT_TINT);
  const lifted = mix(LEAST_DAYLIGHT, 1, strength);
  return { daylight: [colour[0] * lifted, colour[1] * lifted, colour[2] * lifted], blockLight, sky: 1 };
}

// pinnedTicks gives the tick of a day that's kept to for a pinned time. The day's the middle of the
// longest time that daylight's at its strongest, and the night's the middle of the longest time
// that it's at its weakest.
export function pinnedTicks(day: Day, time: PinnedTime): number {
  const { strengths } = day;
  const peak = time === 'day' ? Math.max(...strengths) : Math.min(...strengths);
  const atPeak = strengths.map(strength => Math.abs(strength - peak) < 0.001);
  // Going round twice finds the longest run even if it goes past the end of the day
  let longest = { start: 0, length: 0 }, start = 0, length = 0;
  for (let i = 0; i < strengths.length * 2; i++) {
    if (!atPeak[i % strengths.length]) {
      length = 0;
      continue;
    }
    if (length === 0) start = i;
    length = Math.min(length + 1, strengths.length);
    if (length > longest.length) longest = { start, length };
  }
  return (longest.start + (longest.length - 1) / 2) % strengths.length * day.ticks / strengths.length;
}

// mixLight gives light that's part of the way from one to another, from 0 to 1
export function mixLight(from: Light, to: Light, part: number): Light {
  return {
    daylight: mixColours(from.daylight, to.daylight, part),
    blockLight: mixColours(from.blockLight, to.blockLight, part),
    sky: mix(from.sky, to.sky, part),
  };
}

function mix(from: number, to: number, part: number): number {
  return from + (to - from) * part;
}

function mixColours(from: Colour, to: Colour, part: number): Colour {
  return [mix(from[0], to[0], part), mix(from[1], to[1], part), mix(from[2], to[2], part)];
}

// Reads a colour written as `#rrggbb`
function colourOf(written: string): Colour {
  const value = Number.parseInt(written.slice(1), 16);
  return [(value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255];
}
