import { type DrawnLooks, fetchDrawnLooks, fetchLooks, type Looks } from '../looks/looks';
import { type ClockTime, fetchClocks } from '../map/clocks';
import { fetchWorlds, type WorldDetails } from '../map/worlds';
import { readRelief, type Relief, type ReliefPos } from '../relief/relief';
import { buildMesh, type Mesh, type MeshOptions, tileKey, type TilePos } from './mesh';
import { readMessage } from './message';
import { tilePassages } from './passages';

// Request asks the worker for the list of worlds, or for one of the worlds' times on its server's
// clocks, how everything looks, a tile, or a relief, or to drop a tile it was asked for, if it
// hasn't started building it
export type Request =
  | { kind: 'worlds' }
  | { kind: 'clocks'; world: string }
  | { kind: 'looks'; world: string }
  | TileRequest
  | { kind: 'drop'; world: string; map: string; pos: TilePos }
  | { kind: 'relief'; world: string; map: string; pos: ReliefPos };

// TileRequest asks for a tile, with the passages through its sections if `passages` is true
export type TileRequest = {
  kind: 'tile'; world: string; map: string; pos: TilePos; options: MeshOptions; passages: boolean;
};

// Reply is the worker's answer. The looks are undefined if the service doesn't have them yet, and
// so is a tile or a relief if none of it has been explored. A tile that's dropped is either
// `dropped`, or built anyway if it was too late.
export type Reply =
  | { kind: 'worlds'; worlds: WorldDetails[] }
  | { kind: 'clocks'; world: string; times: ClockTime[] }
  | { kind: 'looks'; world: string; drawn: DrawnLooks | undefined }
  | { kind: 'tile'; world: string; map: string; pos: TilePos; tile: BuiltTile | undefined }
  | { kind: 'dropped'; world: string; map: string; pos: TilePos }
  | { kind: 'relief'; world: string; map: string; pos: ReliefPos; relief: Relief | undefined }
  | { kind: 'failed'; request: Request; reason: string };

// BuiltTile is a tile that's ready to go on the graphics chip: its faces, and the passages through
// its sections, as `tilePassages` gives them, if they were asked for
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

// looks is how everything looks in the world whose tiles were last asked for, which they're built
// with. It's fetched for the world's first tile, unless the worker's already been asked for it, and
// it's only kept for one world, as only one is shown at once.
let looks: { world: string; fetched: Promise<Looks | undefined> } | undefined;

// waiting has the tiles the worker's been asked for, but hasn't started building, in the order they
// were asked for. A tile can be asked for again before the first is built, e.g. with other options.
const waiting: WaitingTile[] = [];
// Whether building the next tile that's been fetched is due
let buildIsDue = false;

self.onmessage = async ({ data: request }: MessageEvent<Request>) => {
  try {
    switch (request.kind) {
      case 'worlds': send({ kind: 'worlds', worlds: await fetchWorlds() }); break;
      case 'clocks': send({ kind: 'clocks', world: request.world, times: await fetchClocks(request.world) }); break;
      case 'looks': await sendLooks(request.world); break;
      case 'tile': await fetchTile(request); break;
      case 'drop': dropTile(request.world, request.map, request.pos); break;
      case 'relief': await sendRelief(request.world, request.map, request.pos);
    }
  } catch (e) {
    send({ kind: 'failed', request, reason: e instanceof Error ? e.message : String(e) });
  }
};

async function sendLooks(world: string) {
  const fetched = await fetchDrawnLooks(world);
  if (fetched) looks = { world, fetched: Promise.resolve(fetched.looks) };
  const drawn = fetched?.drawn;
  send({ kind: 'looks', world, drawn }, drawn ? [drawn.atlas.buffer, drawn.shapes.buffer] : []);
}

// Fetches a tile, with how everything looks if the worker doesn't have it yet, then has it built
// once the tiles fetched before it have been, unless it's dropped first
async function fetchTile(request: TileRequest) {
  const { world, map, pos } = request;
  const tile: WaitingTile = { request, fetched: undefined };
  waiting.push(tile);
  let fetched: FetchedTile | undefined;
  try {
    const bytes = await fetchExplored(`/worlds/${world}/maps/${map}/tiles/${pos.x}/${pos.z}`);
    fetched = bytes && { bytes, looks: await looksForTiles(world) };
  } catch (e) {
    stopWaiting(tile);
    throw e;
  }
  // It was dropped while it was fetched
  if (!waiting.includes(tile)) return;
  if (!fetched) {
    stopWaiting(tile);
    send({ kind: 'tile', world, map, pos, tile: undefined });
    return;
  }
  tile.fetched = fetched;
  buildNextSoon();
}

// Drops a tile, if it hasn't started being built
function dropTile(world: string, map: string, pos: TilePos) {
  const key = tileKey(world, map, pos);
  const tile = waiting.find(({ request }) => tileKey(request.world, request.map, request.pos) === key);
  if (!tile) return;
  stopWaiting(tile);
  send({ kind: 'dropped', world, map, pos });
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
  const { world, map, pos, options } = request;
  try {
    const message = readMessage(bytes);
    const mesh = buildMesh(message, pos, looks, options);
    const passages = request.passages ? tilePassages(message, pos, mesh.layers) : undefined;
    const { solid, cutout, translucent } = mesh;
    const moved = [
      solid.words.buffer, cutout.words.buffer, translucent.words.buffer, mesh.orders.buffer, mesh.tints.buffer,
    ];
    if (passages) moved.push(passages.buffer);
    send({ kind: 'tile', world, map, pos, tile: { mesh, passages } }, moved);
  } catch (e) {
    send({ kind: 'failed', request, reason: e instanceof Error ? e.message : String(e) });
  }
}

// Gives how everything looks in a world, fetching it if the worker doesn't have it. Tiles that are
// asked for while it's being fetched wait for the same fetch, and it's fetched again for the next
// tile if it fails, or the service doesn't have it yet.
async function looksForTiles(world: string): Promise<Looks> {
  if (looks?.world !== world) looks = { world, fetched: fetchLooks(world) };
  const { fetched } = looks;
  let found: Looks | undefined;
  try {
    found = await fetched;
  } finally {
    if (!found && looks?.fetched === fetched) looks = undefined;
  }
  if (!found) throw new Error("the service doesn't have what maps are drawn with yet");
  return found;
}

async function sendRelief(world: string, map: string, pos: ReliefPos) {
  const bytes = await fetchExplored(`/worlds/${world}/maps/${map}/reliefs/${pos.level}/${pos.x}/${pos.z}`);
  if (!bytes) {
    send({ kind: 'relief', world, map, pos, relief: undefined });
    return;
  }
  const relief = readRelief(bytes);
  const moved = [relief.colours.buffer, relief.heights.buffer, relief.light.buffer];
  send({ kind: 'relief', world, map, pos, relief }, moved);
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
