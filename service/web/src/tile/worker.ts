import { type DrawnLooks, fetchDrawnLooks, fetchLooks, type Looks } from '../looks/looks';
import { type ClockTime, fetchClocks } from '../map/clocks';
import { fetchMaps, type MapDetails } from '../map/maps';
import { readRelief, type Relief, type ReliefPos } from '../relief/relief';
import { buildMesh, type Mesh, type MeshOptions, tileKey, type TilePos } from './mesh';
import { readMessage } from './message';
import { findPassages } from './passages';

// Request asks the worker for the list of maps, the times on the server's clocks, how everything
// looks, a tile, or a relief, or to drop a tile it was asked for, if it hasn't started building it
export type Request =
  | { kind: 'maps' }
  | { kind: 'clocks' }
  | { kind: 'looks' }
  | TileRequest
  | { kind: 'drop'; map: string; pos: TilePos }
  | { kind: 'relief'; map: string; pos: ReliefPos };

// TileRequest asks for a tile, with the passages through its sections if `passages` is true
export type TileRequest = { kind: 'tile'; map: string; pos: TilePos; options: MeshOptions; passages: boolean };

// Reply is the worker's answer. The looks are undefined if the service doesn't have them yet, and
// so is a tile or a relief if none of it has been explored. A tile that's dropped is either
// `dropped`, or built anyway if it was too late.
export type Reply =
  | { kind: 'maps'; maps: MapDetails[] }
  | { kind: 'clocks'; times: ClockTime[] }
  | { kind: 'looks'; drawn: DrawnLooks | undefined }
  | { kind: 'tile'; map: string; pos: TilePos; tile: BuiltTile | undefined }
  | { kind: 'dropped'; map: string; pos: TilePos }
  | { kind: 'relief'; map: string; pos: ReliefPos; relief: Relief | undefined }
  | { kind: 'failed'; request: Request; reason: string };

// BuiltTile is a tile that's ready to go on the graphics chip: its faces, and the passages through
// its sections, as `findPassages` gives them, if they were asked for
export interface BuiltTile {
  mesh: Mesh;
  passages: Uint8Array | undefined;
}

// WaitingTile is a tile that's waiting to be built. Its `fetched` is undefined until its bytes, and
// how everything looks, have been fetched.
interface WaitingTile {
  request: TileRequest;
  fetched: FetchedTile | undefined;
}

interface FetchedTile {
  bytes: Uint8Array;
  looks: Looks;
}

// looks is how everything looks, which tiles are built with. It's fetched for the first tile,
// unless the worker's already been asked for it.
let looks: Looks | undefined;
let fetchingLooks: Promise<Looks | undefined> | undefined;

// waiting has the tiles the worker's been asked for, but hasn't started building, in the order they
// were asked for. A tile can be asked for again before the first is built, e.g. with other options.
const waiting: WaitingTile[] = [];
// Whether building the next tile that's been fetched is due
let buildIsDue = false;

self.onmessage = async ({ data: request }: MessageEvent<Request>) => {
  try {
    switch (request.kind) {
      case 'maps': send({ kind: 'maps', maps: await fetchMaps() }); break;
      case 'clocks': send({ kind: 'clocks', times: await fetchClocks() }); break;
      case 'looks': await sendLooks(); break;
      case 'tile': await fetchTile(request); break;
      case 'drop': dropTile(request.map, request.pos); break;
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

// Fetches a tile, with how everything looks if the worker doesn't have it yet, then has it built
// once the tiles fetched before it have been, unless it's dropped first
async function fetchTile(request: TileRequest) {
  const { map, pos } = request;
  const tile: WaitingTile = { request, fetched: undefined };
  waiting.push(tile);
  let fetched: FetchedTile | undefined;
  try {
    const bytes = await fetchExplored(`/maps/${map}/tiles/${pos.x}/${pos.z}`);
    fetched = bytes && { bytes, looks: await looksForTiles() };
  } catch (e) {
    stopWaiting(tile);
    throw e;
  }
  // It was dropped while it was fetched
  if (!waiting.includes(tile)) return;
  if (!fetched) {
    stopWaiting(tile);
    send({ kind: 'tile', map, pos, tile: undefined });
    return;
  }
  tile.fetched = fetched;
  buildNextSoon();
}

// Drops a tile, if it hasn't started being built
function dropTile(map: string, pos: TilePos) {
  const key = tileKey(map, pos);
  const tile = waiting.find(({ request }) => tileKey(request.map, request.pos) === key);
  if (!tile) return;
  stopWaiting(tile);
  send({ kind: 'dropped', map, pos });
}

function stopWaiting(tile: WaitingTile) {
  waiting.splice(waiting.indexOf(tile), 1);
}

// Has the next tile that's been fetched built soon. It's not built straight away, so any requests
// to drop it that came while the last was built are read first.
function buildNextSoon() {
  if (buildIsDue) return;
  buildIsDue = true;
  setTimeout(buildNext);
}

// Builds the first tile that's been fetched, and has the next one built after it
function buildNext() {
  buildIsDue = false;
  for (const tile of waiting) {
    if (!tile.fetched) continue;
    stopWaiting(tile);
    buildTile(tile.request, tile.fetched);
    buildNextSoon();
    return;
  }
}

// Builds a tile, and sends it
function buildTile(request: TileRequest, { bytes, looks }: FetchedTile) {
  const { map, pos, options } = request;
  try {
    const message = readMessage(bytes);
    const mesh = buildMesh(message, pos, looks, options);
    const passages = request.passages ? findPassages(message, pos, mesh.layers) : undefined;
    const { solid, cutout, translucent } = mesh;
    const moved = [solid.words.buffer, cutout.words.buffer, translucent.words.buffer, mesh.tints.buffer];
    if (passages) moved.push(passages.buffer);
    send({ kind: 'tile', map, pos, tile: { mesh, passages } }, moved);
  } catch (e) {
    send({ kind: 'failed', request, reason: e instanceof Error ? e.message : String(e) });
  }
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
