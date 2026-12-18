import { createElement, type SVGProps } from 'react';

// The icons that the page uses, from Pixelarticons, or drawn to match them. They're drawn on a grid
// of 24 pixels, so they're only crisp at whole multiples of that, or half on screens with twice as
// many pixels.
export { ArrowUp } from 'pixelarticons/react/ArrowUp.js';
export { Check } from 'pixelarticons/react/Check.js';
export { ChevronDown } from 'pixelarticons/react/ChevronDown.js';
export { Clock } from 'pixelarticons/react/Clock.js';
export { Close } from 'pixelarticons/react/Close.js';
export { Eye } from 'pixelarticons/react/Eye.js';
export { Flag } from 'pixelarticons/react/Flag.js';
export { Gps } from 'pixelarticons/react/Gps.js';
export { Heart } from 'pixelarticons/react/Heart.js';
export { Keyboard } from 'pixelarticons/react/Keyboard.js';
export { Link } from 'pixelarticons/react/Link.js';
export { Loader } from 'pixelarticons/react/Loader.js';
export { Map as MapIcon } from 'pixelarticons/react/Map.js';
export { MapPin } from 'pixelarticons/react/MapPin.js';
export { Minus } from 'pixelarticons/react/Minus.js';
export { Moon } from 'pixelarticons/react/Moon.js';
export { Plus } from 'pixelarticons/react/Plus.js';
export { Redo } from 'pixelarticons/react/Redo.js';
export { SettingsCog } from 'pixelarticons/react/SettingsCog.js';
export { Sun } from 'pixelarticons/react/Sun.js';
export { Undo } from 'pixelarticons/react/Undo.js';
export { Users } from 'pixelarticons/react/Users.js';
export { WarningDiamond } from 'pixelarticons/react/WarningDiamond.js';

// LAYERS_PATH is three flat slabs, one above another, each outlined in pixels the size of
// Pixelarticons' own, as their free icons have none for layers
const LAYERS_PATH = 'M8 1h8v2H8zM4 3h4v2H4zM16 3h4v2H16zM0 5h4v2H0zM20 5h4v2H20zM4 7h4v2H4zM16 7h4v2H16zM8 9h8v2H8z'
  + 'M0 11h4v2H0zM20 11h4v2H20zM4 13h4v2H4zM16 13h4v2H16zM8 15h8v2H8zM0 17h4v2H0zM20 17h4v2H20zM4 19h4v2H4z'
  + 'M16 19h4v2H16zM8 21h8v2H8z';

// LayersIcon is the icon for the layers of markers on the map
export function LayersIcon(props: SVGProps<SVGSVGElement>) {
  const svg = { viewBox: '0 0 24 24', width: '24', height: '24', fill: 'currentColor', ...props };
  return createElement('svg', svg, createElement('path', { d: LAYERS_PATH }));
}
