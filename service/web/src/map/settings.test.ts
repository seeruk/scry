import { beforeEach, expect, test } from 'vitest';
import { MAX_RELIEF_ZOOM } from './camera';
import { DEFAULT_SETTINGS, keepFoundResolution, keepSettings, readFoundResolution, readSettings } from './settings';

// A stand-in for the browser's storage, which tests don't have
beforeEach(() => {
  const kept = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  } as Partial<Storage> as Storage;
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
