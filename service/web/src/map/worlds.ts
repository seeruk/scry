import type { MapDetails } from './maps';

// WorldDetails is one of the worlds that the service lists, which are the ones visitors can see
export interface WorldDetails {
  id: string;
  name: string;
  // archived is whether its owner has set it as no longer played, so nothing that needs its server
  // to be running is shown, e.g. the time on the server
  archived: boolean;
  // maps is the maps that visitors can see in it
  maps: MapDetails[];
}

// fetchWorlds gets the list of worlds from the service
export async function fetchWorlds(): Promise<WorldDetails[]> {
  const reply = await fetch('/worlds');
  if (!reply.ok) throw new Error(`the service replied with ${reply.status}`);
  return (await reply.json() as { worlds: WorldDetails[] }).worlds;
}
