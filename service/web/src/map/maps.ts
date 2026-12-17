import type { Colour, Lighting } from './lighting';

// MapDetails is one of the maps that the service lists, which are the ones visitors can see
export interface MapDetails {
  id: string;
  name: string;
  // dimension is the Minecraft server's dimension that it's a map of, e.g. `minecraft:the_nether`
  dimension: string;
  kind: MapKind;
  // scale is how far apart things are in its dimension, compared to others. Its X and Z, times its
  // scale, are where the same place is in a dimension with a scale of 1.
  scale: number;
  lighting?: Lighting;
}

// MapKind is which of a dimension's blocks are on a map: what daylight reaches or can be seen from
// the sky on a surface map, or everything that touches air or a fluid on a cave map
export type MapKind = 'surface' | 'cave';

// The colour behind each dimension's maps, which is about the colour of its sky or fog in the game
const BACKGROUNDS: Record<string, Colour> = {
  'minecraft:overworld': [0.56, 0.66, 0.75],
  'minecraft:the_nether': [0.2, 0.05, 0.04],
  'minecraft:the_end': [0.1, 0.08, 0.12],
};

// The dimension that isn't linked to others by place, as the game takes everything that goes in or
// out of it to the same places
const UNLINKED = 'minecraft:the_end';

// fetchMaps gets the list of maps from the service
export async function fetchMaps(): Promise<MapDetails[]> {
  const reply = await fetch('/maps');
  if (!reply.ok) throw new Error(`the service replied with ${reply.status}`);
  return (await reply.json() as { maps: MapDetails[] }).maps;
}

// samePlace gives where a place in one map is in another, scaled between their dimensions as the
// game links them. It's undefined if their dimensions aren't linked, i.e. the End and any other.
export function samePlace(
  from: MapDetails, to: MapDetails, x: number, z: number,
): { x: number; z: number } | undefined {
  if (from.dimension !== to.dimension && (from.dimension === UNLINKED || to.dimension === UNLINKED)) return undefined;
  const scale = from.scale / to.scale;
  return { x: x * scale, z: z * scale };
}

// backgroundOf gives the colour behind a dimension's maps, in full daylight. Dimensions added by
// mods have the Overworld's.
export function backgroundOf(dimension: string): Colour {
  return BACKGROUNDS[dimension] ?? BACKGROUNDS['minecraft:overworld']!;
}
