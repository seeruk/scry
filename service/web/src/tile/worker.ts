import { fetchLooks, type DrawnLooks, type Looks } from '../looks/looks';
import { readRelief, type Relief, type ReliefPos } from '../relief/relief';
import { buildMesh, type Mesh, type TilePos } from './mesh';
import { readMessage } from './message';

// Request asks the worker for how everything looks, for a tile, which it can only build once it has
// the looks, or for a relief
export type Request =
  | { kind: 'looks' }
  | { kind: 'tile'; map: string; pos: TilePos }
  | { kind: 'relief'; map: string; pos: ReliefPos };

// Reply is the worker's answer. The looks are undefined if the service doesn't have them yet, and
// so is a tile's mesh or a relief if none of it has been explored.
export type Reply =
  | { kind: 'looks'; drawn: DrawnLooks | undefined }
  | { kind: 'tile'; pos: TilePos; mesh: Mesh | undefined }
  | { kind: 'relief'; pos: ReliefPos; relief: Relief | undefined }
  | { kind: 'failed'; request: Request; reason: string };

let looks: Looks | undefined;

self.onmessage = async ({ data: request }: MessageEvent<Request>) => {
  try {
    switch (request.kind) {
      case 'looks': await sendLooks(); break;
      case 'tile': await sendTile(request.map, request.pos); break;
      case 'relief': await sendRelief(request.map, request.pos);
    }
  } catch (e) {
    send({ kind: 'failed', request, reason: e instanceof Error ? e.message : String(e) });
  }
};

async function sendLooks() {
  const fetched = await fetchLooks();
  looks = fetched?.looks;
  const drawn = fetched?.drawn;
  send({ kind: 'looks', drawn }, drawn ? [drawn.atlas.buffer, drawn.shapes.buffer] : []);
}

async function sendTile(map: string, pos: TilePos) {
  const bytes = await fetchExplored(`/maps/${map}/tiles/${pos.x}/${pos.z}`);
  if (!bytes) {
    send({ kind: 'tile', pos, mesh: undefined });
    return;
  }
  const mesh = buildMesh(readMessage(bytes), pos, looks!);
  send({ kind: 'tile', pos, mesh }, [mesh.solid.buffer, mesh.translucent.buffer]);
}

async function sendRelief(map: string, pos: ReliefPos) {
  const bytes = await fetchExplored(`/maps/${map}/reliefs/${pos.level}/${pos.x}/${pos.z}`);
  if (!bytes) {
    send({ kind: 'relief', pos, relief: undefined });
    return;
  }
  const relief = readRelief(bytes);
  send({ kind: 'relief', pos, relief }, [relief.colours.buffer, relief.heights.buffer]);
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
