import { clamp, MAX_ZOOM, MIN_ZOOM } from './camera';

// View is which way a map is looked at
export type View = 'isometric' | 'top-down';

// Place is what of a map is on the screen, which is kept in the page's address so it can be shared
export interface Place {
  x: number;
  z: number;
  zoom: number;
  view: View;
}

const START: Place = { x: 0, z: 0, zoom: 6, view: 'isometric' };

// readPlace reads a place from the part of an address after its #. Anything that's missing or
// wrong is as it'd be at the start.
export function readPlace(hash: string): Place {
  const values = new URLSearchParams(hash.replace(/^#/, ''));
  const number = (name: 'x' | 'z' | 'zoom') => {
    const value = Number.parseFloat(values.get(name) ?? '');
    return Number.isFinite(value) ? value : START[name];
  };
  return {
    x: number('x'),
    z: number('z'),
    zoom: clamp(number('zoom'), MIN_ZOOM, MAX_ZOOM),
    view: values.get('view') === 'top-down' ? 'top-down' : START.view,
  };
}

// writePlace gives a place as it's written in an address, starting with the #
export function writePlace({ x, z, zoom, view }: Place): string {
  return `#x=${Math.round(x)}&z=${Math.round(z)}&zoom=${Number(zoom.toPrecision(3))}&view=${view}`;
}
