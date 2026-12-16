// The most memory a device can have, in gigabytes, and still be taken to be low on it
const LOW_MEMORY = 4;

// isLowOnMemory tells if the device is low on memory, from what the browser says it has. Not every
// browser says (e.g. Safari), and those are taken to have enough.
export function isLowOnMemory(): boolean {
  const { deviceMemory } = navigator as { deviceMemory?: number };
  return deviceMemory !== undefined && deviceMemory <= LOW_MEMORY;
}
