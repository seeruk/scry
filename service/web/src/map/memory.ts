// The most memory a device can have, in gigabytes, and still be taken to be low on it
const LOW_MEMORY = 4;

// isLowOnMemory tells if the device is low on memory, from what the browser says it has. Not every
// browser says (e.g. Safari), so then phones and tablets are taken to be low on it, as they close
// pages that use a lot of it sooner, and computers are taken to have enough.
export function isLowOnMemory(): boolean {
  const { deviceMemory, maxTouchPoints } = navigator as { deviceMemory?: number; maxTouchPoints?: number };
  if (deviceMemory === undefined) return (maxTouchPoints ?? 0) > 0;
  return deviceMemory <= LOW_MEMORY;
}
