import { type DrawnLooks, fetchDrawnLooks, fetchLooks, type Looks } from '../looks/looks';
import { type ClockTime, fetchClocks } from '../map/clocks';
import { fetchMaps, type MapDetails } from '../map/maps';
import { readRelief, type Relief, type ReliefPos } from '../relief/relief';
import { buildMesh, type Mesh, type MeshOptions, type TilePos } from './mesh';
import { readMessage } from './message';
import { findPassages } from './passages';

// Request asks the worker for the list of maps, the times on the server's clocks, how everything
// looks, a tile, or a relief
export type Request =
  | { kind: 'maps' }
  | { kind: 'clocks' }
  | { kind: 'looks' }
  | { kind: 'tile'; map: string; pos: TilePos; options: MeshOptions }
  | { kind: 'relief'; map: string; pos: ReliefPos };

// Reply is the worker's answer. The looks are undefined if the service doesn't have them yet, and
// so is a tile or a relief if none of it has been explored.
export type Reply =
  | { kind: 'maps'; maps: MapDetails[] }
  | { kind: 'clocks'; times: ClockTime[] }
  | { kind: 'looks'; drawn: DrawnLooks | undefined }
  | { kind: 'tile'; map: string; pos: TilePos; tile: BuiltTile | undefined }
  | { kind: 'relief'; map: string; pos: ReliefPos; relief: Relief | undefined }
  | { kind: 'failed'; request: Request; reason: string };

// BuiltTile is a tile that's ready to go on the graphics chip: its faces, and the passages through
// its sections, as `findPassages` gives them
export interface BuiltTile {
  mesh: Mesh;
  passages: Uint8Array;
}

// looks is how everything looks, which tiles are built with. It's fetched for the first tile,
// unless the worker's already been asked for it.
let looks: Looks | undefined;
let fetchingLooks: Promise<Looks | undefined> | undefined;

self.onmessage = async ({ data: request }: MessageEvent<Request>) => {
  try {
    switch (request.kind) {
      case 'maps': send({ kind: 'maps', maps: await fetchMaps() }); break;
      case 'clocks': send({ kind: 'clocks', times: await fetchClocks() }); break;
      case 'looks': await sendLooks(); break;
      case 'tile': await sendTile(request.map, request.pos, request.options); break;
      case 'relief': await sendRelief(request.map, request.pos);
    }
  } catch (e) {
    send({ kind: 'failed', request, reason: e instanceof Error ? e.message : String(e) });
  }
};

async function sendLooks() {
  const fetched = await fetchDrawnLooks();
  looks = fetched?.looks;
  const drawn = fetched?.drawn;
  send({ kind: 'looks', drawn }, drawn ? [drawn.atlas.buffer, drawn.shapes.buffer] : []);
}

async function sendTile(map: string, pos: TilePos, options: MeshOptions) {
  const bytes = await fetchExplored(`/maps/${map}/tiles/${pos.x}/${pos.z}`);
  if (!bytes) {
    send({ kind: 'tile', map, pos, tile: undefined });
    return;
  }
  const message = readMessage(bytes);
  const mesh = buildMesh(message, pos, await looksForTiles(), options);
  const passages = findPassages(message, pos, mesh.layers);
  const { solid, cutout, translucent } = mesh;
  send(
    { kind: 'tile', map, pos, tile: { mesh, passages } },
    [solid.words.buffer, cutout.words.buffer, translucent.words.buffer, mesh.tints.buffer, passages.buffer],
  );
}

// Gives how everything looks, fetching it if the worker doesn't have it yet. Tiles that are asked
// for while it's being fetched wait for the same fetch.
async function looksForTiles(): Promise<Looks> {
  if (!looks) {
    fetchingLooks ??= fetchLooks().finally(() => {
      fetchingLooks = undefined;
    });
    looks = await fetchingLooks;
  }
  if (!looks) throw new Error("the service doesn't have what maps are drawn with yet");
  return looks;
}

async function sendRelief(map: string, pos: ReliefPos) {
  const bytes = await fetchExplored(`/maps/${map}/reliefs/${pos.level}/${pos.x}/${pos.z}`);
  if (!bytes) {
    send({ kind: 'relief', map, pos, relief: undefined });
    return;
  }
  const relief = readRelief(bytes);
  send({ kind: 'relief', map, pos, relief }, [relief.colours.buffer, relief.heights.buffer, relief.light.buffer]);
}

// Fetches a tile or relief, which is undefined if none of it has been explored
async function fetchExplored(path: string): Promise<Uint8Array | undefined> {
  const reply = await fetch(path);
  if (reply.status === 204) return undefined;
  if (!reply.ok) throw new Error(`the service replied with ${reply.status}`);
  return new Uint8Array(await reply.arrayBuffer());
}

// Moves what's in `transfer` to the page, instead of copying it
function send(reply: Reply, transfer: Transferable[] = []) {
  self.postMessage(reply, { transfer });
}
