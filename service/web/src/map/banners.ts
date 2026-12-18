import type { WorldDetails } from './worlds';

// NamedBanner is a banner that a player's named, with the maps it can be seen on
export interface NamedBanner {
  // id is the same for the banner on each of its maps
  id: string;
  dimension: string;
  x: number;
  y: number;
  z: number;
  // colour is the name of its base's dye, e.g. `light_blue`
  colour: string;
  name: string;
  // maps has the IDs of the maps it can be seen on, in the order of the world's maps
  maps: string[];
}

// ListedBanner is a banner on one map, as the service lists it
interface ListedBanner {
  map: string;
  x: number;
  y: number;
  z: number;
  colour: string;
  name: string;
}

// DYE_COLOURS has the colour of each dye, as the game draws a banner's base in it
const DYE_COLOURS = new Map([
  ['white', '#f9fffe'], ['orange', '#f9801d'], ['magenta', '#c74ebd'], ['light_blue', '#3ab3da'],
  ['yellow', '#fed83d'], ['lime', '#80c71f'], ['pink', '#f38baa'], ['gray', '#474f52'],
  ['light_gray', '#9d9d97'], ['cyan', '#169c9c'], ['purple', '#8932b8'], ['blue', '#3c44aa'],
  ['brown', '#835432'], ['green', '#5e7c16'], ['red', '#b02e26'], ['black', '#1d1d21'],
]);

// fetchBanners gets the named banners that can be seen on a world's maps from the service
export async function fetchBanners(world: WorldDetails): Promise<NamedBanner[]> {
  const reply = await fetch(`/worlds/${world.id}/banners`);
  if (!reply.ok) throw new Error(`the service couldn't send the banners (${reply.status})`);
  const { banners } = await reply.json() as { banners: ListedBanner[] };
  return byPlace(world, banners);
}

// byPlace puts together the banners in the same place in the same dimension, as they're the same
// banner on different maps, sorted by name. Banners on maps that aren't in the world's list are
// left out.
export function byPlace(world: WorldDetails, listed: ListedBanner[]): NamedBanner[] {
  const banners = new Map<string, NamedBanner>();
  for (const { map, x, y, z, colour, name } of listed) {
    const dimension = world.maps.find(({ id }) => id === map)?.dimension;
    if (dimension === undefined) continue;
    const id = `${dimension} ${x} ${y} ${z}`;
    const banner = banners.get(id) ?? { id, dimension, x, y, z, colour, name, maps: [] };
    banner.maps.push(map);
    banners.set(id, banner);
  }
  return [...banners.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// dyeColour gives the colour of a dye, by its name, or white if it isn't one of the game's
export function dyeColour(dye: string): string {
  return DYE_COLOURS.get(dye) ?? DYE_COLOURS.get('white')!;
}
