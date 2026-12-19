import { clamp, DEFAULT_RELIEF_ZOOM, MAX_RELIEF_ZOOM, MIN_RELIEF_ZOOM } from './camera';

// FrameRate is how many frames a second to aim for, or `screen` for as many as the screen shows
export type FrameRate = 60 | 30 | 'screen';

// Resolution is how many of the screen's pixels are drawn
export type Resolution = 'full' | 'half';

// Crosshair is when crosshairs are shown: on what the camera's turning around while it turns, in
// the middle of the screen at all other times too, or never. With `auto`, they're always shown on
// touch screens, where there's no pointer to show the coordinates of, and while turning elsewhere.
export type Crosshair = 'auto' | 'turning' | 'always' | 'never';

// Settings is how a visitor likes maps drawn on their device, which is kept in their browser
export interface Settings {
  // frameRate is how many frames a second to aim for, and the most that are drawn
  frameRate: FrameRate;
  // reliefZoom is how far out blocks are drawn, as a Camera's, or `auto` to find what suits the
  // device
  reliefZoom: number | 'auto';
  // resolution is how many of the screen's pixels are drawn, or `auto` to suit the device
  resolution: Resolution | 'auto';
  antialiasing: boolean;
  // smoothEdges blends the edges of see-through parts of textures, e.g. leaves, which needs
  // anti-aliasing
  smoothEdges: boolean;
  // smoothLighting blends light across faces, and darkens their corners where blocks meet
  smoothLighting: boolean;
  // showFrameRate shows how many frames were drawn in the last second, over the map
  showFrameRate: boolean;
  // switchMapsTo is where switching to a map of another dimension goes: back to where the camera
  // last was in it, or to the same place, as the game links dimensions
  switchMapsTo: 'last-place' | 'same-place';
  crosshair: Crosshair;
}

export const DEFAULT_SETTINGS: Settings = {
  frameRate: 60,
  reliefZoom: 'auto',
  resolution: 'auto',
  antialiasing: true,
  smoothEdges: true,
  smoothLighting: true,
  showFrameRate: false,
  switchMapsTo: 'last-place',
  crosshair: 'auto',
};

const CROSSHAIRS: readonly Crosshair[] = ['auto', 'turning', 'always', 'never'];

// Layers is which layers a visitor has on the map, which is kept in their browser
export interface Layers {
  players: boolean;
  banners: boolean;
  // mods has whether each of the layers that other mods put on maps is shown, by its ID. Any that
  // isn't in it is shown.
  mods: Record<string, boolean>;
}

// Where the settings are kept in the browser, and the relief zoom and resolution that have been
// found to suit it
const SETTINGS_KEY = 'scry.settings';
const LAYERS_KEY = 'scry.layers';
const FOUND_RELIEF_ZOOM_KEY = 'scry.reliefZoom';
const FOUND_RESOLUTION_KEY = 'scry.resolution';

// readSettings gives the settings kept in the browser, with the defaults for any that are missing
// or wrong
export function readSettings(): Settings {
  const kept = readJson(SETTINGS_KEY) as Partial<Record<keyof Settings, unknown>>;
  const { reliefZoom } = kept;
  return {
    frameRate: kept.frameRate === 30 || kept.frameRate === 'screen' ? kept.frameRate : DEFAULT_SETTINGS.frameRate,
    reliefZoom: typeof reliefZoom === 'number' && Number.isFinite(reliefZoom)
      ? clamp(reliefZoom, MIN_RELIEF_ZOOM, MAX_RELIEF_ZOOM)
      : DEFAULT_SETTINGS.reliefZoom,
    resolution: kept.resolution === 'full' || kept.resolution === 'half'
      ? kept.resolution
      : DEFAULT_SETTINGS.resolution,
    antialiasing: typeof kept.antialiasing === 'boolean' ? kept.antialiasing : DEFAULT_SETTINGS.antialiasing,
    smoothEdges: typeof kept.smoothEdges === 'boolean' ? kept.smoothEdges : DEFAULT_SETTINGS.smoothEdges,
    smoothLighting: typeof kept.smoothLighting === 'boolean' ? kept.smoothLighting : DEFAULT_SETTINGS.smoothLighting,
    showFrameRate: typeof kept.showFrameRate === 'boolean' ? kept.showFrameRate : DEFAULT_SETTINGS.showFrameRate,
    switchMapsTo: kept.switchMapsTo === 'same-place' ? 'same-place' : DEFAULT_SETTINGS.switchMapsTo,
    crosshair: CROSSHAIRS.find(crosshair => crosshair === kept.crosshair) ?? DEFAULT_SETTINGS.crosshair,
  };
}

// crosshairOn gives when crosshairs are shown, with `auto` as it is on this device
export function crosshairOn(crosshair: Crosshair): Exclude<Crosshair, 'auto'> {
  if (crosshair !== 'auto') return crosshair;
  return matchMedia('(pointer: coarse)').matches ? 'always' : 'turning';
}

// keepSettings keeps the settings in the browser
export function keepSettings(settings: Settings) {
  writeJson(SETTINGS_KEY, settings);
}

// readLayers gives the layers kept in the browser, with any that are missing or wrong on
export function readLayers(): Layers {
  const kept = readJson(LAYERS_KEY) as Partial<Record<keyof Layers, unknown>>;
  const mods = typeof kept.mods === 'object' && kept.mods !== null ? kept.mods : {};
  return {
    players: kept.players !== false,
    banners: kept.banners !== false,
    mods: Object.fromEntries(Object.entries(mods).filter(([, shown]) => typeof shown === 'boolean')),
  };
}

// isModLayerShown gives whether a layer that another mod puts on maps is shown, by its ID
export function isModLayerShown(layers: Layers, id: string): boolean {
  return layers.mods[id] !== false;
}

// keepLayers keeps the layers in the browser
export function keepLayers(layers: Layers) {
  writeJson(LAYERS_KEY, layers);
}

// readFoundReliefZoom gives the relief zoom that's been found to suit the device, or the default
export function readFoundReliefZoom(): number {
  const found = readJson(FOUND_RELIEF_ZOOM_KEY);
  if (typeof found !== 'number' || !Number.isFinite(found)) return DEFAULT_RELIEF_ZOOM;
  return clamp(found, MIN_RELIEF_ZOOM, MAX_RELIEF_ZOOM);
}

// keepFoundReliefZoom keeps the relief zoom that's been found to suit the device in the browser
export function keepFoundReliefZoom(zoom: number) {
  writeJson(FOUND_RELIEF_ZOOM_KEY, zoom);
}

// readFoundResolution gives the resolution that's been found to suit the device, or half if none
// has been yet
export function readFoundResolution(): Resolution {
  return readJson(FOUND_RESOLUTION_KEY) === 'full' ? 'full' : 'half';
}

// keepFoundResolution keeps the resolution that's been found to suit the device in the browser
export function keepFoundResolution(resolution: Resolution) {
  writeJson(FOUND_RESOLUTION_KEY, resolution);
}

// Browsers can refuse to keep anything, e.g. in private windows, so nothing's kept then
function readJson(key: string): unknown {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return value ?? {};
  } catch {
    return {};
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // It's only for next time
  }
}
