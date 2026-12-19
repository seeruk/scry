import type { WorldDetails } from './worlds';

// ModLayer is a layer that another mod puts on a world's maps
export interface ModLayer {
  // id identifies the layer in its world. It's a namespace and a path, as the game's IDs are.
  id: string;
  name: string;
  // colour is the layer's colour, as `#rrggbb`, which is undefined for the page to pick one
  colour?: string;
  areas: Area[];
}

// Area is a part of a dimension that's in a layer, with a name
export interface Area {
  dimension: string;
  name: string;
  description?: string;
  // rectangles are the blocks it covers, which can touch or overlap
  rectangles: Rectangle[];
}

// Rectangle is the blocks from one block to another, both included, by their x and z
export type Rectangle = [west: number, north: number, east: number, south: number];

// fetchModLayers gets the layers that other mods put on a world's maps from the service
export async function fetchModLayers(world: WorldDetails): Promise<ModLayer[]> {
  const reply = await fetch(`/worlds/${world.id}/layers`);
  if (!reply.ok) throw new Error(`the service couldn't send the layers (${reply.status})`);
  const { layers } = await reply.json() as { layers: ModLayer[] };
  return layers;
}
