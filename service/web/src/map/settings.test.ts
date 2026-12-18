import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MAX_RELIEF_ZOOM } from './camera';
import {
  crosshairOn, DEFAULT_SETTINGS, keepFoundResolution, keepLayers, keepSettings, readFoundResolution, readLayers,
  readSettings,
} from './settings';

// A stand-in for the browser's storage, which tests don't have
beforeEach(() => {
  const kept = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  } as Partial<Storage> as Storage;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("the settings that were kept are read back, and they're the defaults until then", () => {
  expect(readSettings()).toEqual(DEFAULT_SETTINGS);
  const settings = {
    ...DEFAULT_SETTINGS, frameRate: 30, reliefZoom: 4, resolution: 'half', smoothLighting: false,
    showFrameRate: true, switchMapsTo: 'same-place', crosshair: 'always',
  } as const;
  keepSettings(settings);
  expect(readSettings()).toEqual(settings);
  keepSettings({ ...settings, frameRate: 'screen' });
  expect(readSettings().frameRate).toBe('screen');
});

test('settings that are wrong are the defaults, and the relief zoom is kept within its limits', () => {
  localStorage.setItem('scry.settings', JSON.stringify({ frameRate: 45, reliefZoom: 99, antialiasing: 'yes' }));
  expect(readSettings()).toEqual({ ...DEFAULT_SETTINGS, reliefZoom: MAX_RELIEF_ZOOM });
  localStorage.setItem('scry.settings', 'not json');
  expect(readSettings()).toEqual(DEFAULT_SETTINGS);
});

test("the resolution that's been found is read back, and it's half until one has been", () => {
  expect(readFoundResolution()).toBe('half');
  keepFoundResolution('full');
  expect(readFoundResolution()).toBe('full');
});

test('crosshairs are always shown on touch screens if they show by themselves, and while turning elsewhere', () => {
  const touch = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }));
  touch(true);
  expect(crosshairOn('auto')).toBe('always');
  expect(crosshairOn('never')).toBe('never');
  touch(false);
  expect(crosshairOn('auto')).toBe('turning');
});

test("the layers that were kept are read back, and they're all on until then", () => {
  expect(readLayers()).toEqual({ players: true, banners: true });
  keepLayers({ players: false, banners: true });
  expect(readLayers()).toEqual({ players: false, banners: true });
  localStorage.setItem('scry.layers', JSON.stringify({ players: 'no' }));
  expect(readLayers()).toEqual({ players: true, banners: true });
});
