import { afterEach, expect, test, vi } from 'vitest';
import { isLowOnMemory } from './memory';

afterEach(() => {
  vi.unstubAllGlobals();
});

test("what the browser says it has decides, whether it's a computer or a tablet", () => {
  vi.stubGlobal('navigator', { deviceMemory: 2, maxTouchPoints: 0 });
  expect(isLowOnMemory()).toBe(true);
  vi.stubGlobal('navigator', { deviceMemory: 8, maxTouchPoints: 5 });
  expect(isLowOnMemory()).toBe(false);
});

test("if the browser doesn't say, tablets and phones are low on memory, and computers aren't", () => {
  vi.stubGlobal('navigator', { maxTouchPoints: 5 });
  expect(isLowOnMemory()).toBe(true);
  vi.stubGlobal('navigator', { maxTouchPoints: 0 });
  expect(isLowOnMemory()).toBe(false);
});
