import { clamp, MAX_ZOOM, MIN_ZOOM } from './camera';
import type { PinnedTime } from './lighting';

// View is which way a map is looked at
export type View = 'isometric' | 'top-down';

// Time is what time of day a map's shown at: the time on the server, or a pinned time
export type Time = 'live' | PinnedTime;

// Place is what of a map is on the screen, which is kept in the page's address so it can be shared
export interface Place {
  // world is the world's ID, which is undefined for the first that the service lists
  world: string | undefined;
  // map is the map's ID in its world, which is undefined for the world's first
  map: string | undefined;
  x: number;
  z: number;
  zoom: number;
  view: View;
  // rotation is how far the isometric view's turned, in degrees anticlockwise from looking north.
  // It's read and written in whole degrees, from 0 to 359. The top-down view doesn't turn.
  rotation: number;
  // time is the time of day the visitor picked, which is `live` if they haven't
  time: Time;
  // follow is the ID of the player the camera follows, if it follows one
  follow: string | undefined;
}

const START: Place = {
  world: undefined, map: undefined, x: 0, z: 0, zoom: 6, view: 'isometric', rotation: 45, time: 'live',
  follow: undefined,
};
const TIMES: readonly Time[] = ['live', 'day', 'night'];

// readPlace reads a place from the part of an address after its #. Anything that's missing or
// wrong is as it'd be at the start.
export function readPlace(hash: string): Place {
  const values = new URLSearchParams(hash.replace(/^#/, ''));
  const number = (name: 'x' | 'z' | 'zoom' | 'rotation') => {
    const value = Number.parseFloat(values.get(name) ?? '');
    return Number.isFinite(value) ? value : START[name];
  };
  return {
    world: values.get('world') || START.world,
    map: values.get('map') || START.map,
    x: number('x'),
    z: number('z'),
    zoom: clamp(number('zoom'), MIN_ZOOM, MAX_ZOOM),
    view: values.get('view') === 'top-down' ? 'top-down' : START.view,
    rotation: wholeDegrees(number('rotation')),
    time: TIMES.find(time => time === values.get('time')) ?? START.time,
    follow: values.get('follow') || START.follow,
  };
}

// writePlace gives a place as it's written in an address, starting with the #. The rotation, the
// time, and who's followed are left out if they're as they are at the start, and so is the
// rotation in the top-down view.
export function writePlace({ world, map, x, z, zoom, view, rotation, time, follow }: Place): string {
  let place = `x=${Math.round(x)}&z=${Math.round(z)}&zoom=${Number(zoom.toPrecision(3))}&view=${view}`;
  if (map !== undefined) place = `map=${encodeURIComponent(map)}&${place}`;
  if (world !== undefined) place = `world=${encodeURIComponent(world)}&${place}`;
  const degrees = wholeDegrees(rotation);
  if (view === 'isometric' && degrees !== START.rotation) place += `&rotation=${degrees}`;
  if (time !== 'live') place += `&time=${time}`;
  if (follow !== undefined) place += `&follow=${encodeURIComponent(follow)}`;
  return `#${place}`;
}

// wholeDegrees rounds an angle to whole degrees, from 0 to 359
function wholeDegrees(degrees: number): number {
  const turn = 360;
  return (Math.round(degrees) % turn + turn) % turn;
}
