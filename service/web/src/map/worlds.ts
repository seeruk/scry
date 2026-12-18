import type { MapDetails } from './maps';

// WorldDetails is one of the worlds that the service lists, which are the ones visitors can see
export interface WorldDetails {
  id: string;
  name: string;
  // archived is whether its owner has set it as no longer played, so nothing that needs its server
  // to be running is shown, e.g. the time on the server
  archived: boolean;
  // accent is the colour of selected controls in it, as `#rrggbb`, if it has its own
  accent?: string;
  // maps is the maps that visitors can see in it
  maps: MapDetails[];
  // dimensions has the name of each dimension that there's a map of, in the order of its first map
  dimensions: DimensionDetails[];
}

// DimensionDetails is the name of a dimension
export interface DimensionDetails {
  // id is the dimension's ID, e.g. `minecraft:the_nether`
  id: string;
  name: string;
}

// fetchWorlds gets the list of worlds from the service
export async function fetchWorlds(): Promise<WorldDetails[]> {
  const reply = await fetch('/worlds');
  if (!reply.ok) throw new Error(`the service replied with ${reply.status}`);
  return (await reply.json() as { worlds: WorldDetails[] }).worlds;
}
