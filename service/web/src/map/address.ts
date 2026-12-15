import { clamp, MAX_ZOOM, MIN_ZOOM } from './camera';
import type { PinnedTime } from './lighting';

// View is which way a map is looked at
export type View = 'isometric' | 'top-down';

// Time is what time of day a map's shown at: the time on the server, or a pinned time
export type Time = 'live' | PinnedTime;

// Place is what of a map is on the screen, which is kept in the page's address so it can be shared
export interface Place {
  // map is the map's ID, which is undefined for the first that the service lists
  map: string | undefined;
  x: number;
  z: number;
  zoom: number;
  view: View;
  time: Time;
}

const START: Place = { map: undefined, x: 0, z: 0, zoom: 6, view: 'isometric', time: 'live' };
const TIMES: readonly Time[] = ['live', 'day', 'night'];

// readPlace reads a place from the part of an address after its #. Anything that's missing or
// wrong is as it'd be at the start.
export function readPlace(hash: string): Place {
  const values = new URLSearchParams(hash.replace(/^#/, ''));
  const number = (name: 'x' | 'z' | 'zoom') => {
    const value = Number.parseFloat(values.get(name) ?? '');
    return Number.isFinite(value) ? value : START[name];
  };
  return {
    map: values.get('map') || START.map,
    x: number('x'),
    z: number('z'),
    zoom: clamp(number('zoom'), MIN_ZOOM, MAX_ZOOM),
    view: values.get('view') === 'top-down' ? 'top-down' : START.view,
    time: TIMES.find(time => time === values.get('time')) ?? START.time,
  };
}

// writePlace gives a place as it's written in an address, starting with the #. The time's left out
// if it's live, as it's what's shown at the start.
export function writePlace({ map, x, z, zoom, view, time }: Place): string {
  let place = `x=${Math.round(x)}&z=${Math.round(z)}&zoom=${Number(zoom.toPrecision(3))}&view=${view}`;
  if (map !== undefined) place = `map=${encodeURIComponent(map)}&${place}`;
  if (time !== 'live') place += `&time=${time}`;
  return `#${place}`;
}
