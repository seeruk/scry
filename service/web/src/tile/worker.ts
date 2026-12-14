import { fetchLooks, type DrawnLooks, type Looks } from '../looks/looks';
import { buildMesh, type Mesh, type TilePos } from './mesh';
import { readMessage } from './message';

// Request asks the worker for how everything looks, or for a tile, which it can only build once it
// has the looks
export type Request = { kind: 'looks' } | { kind: 'tile'; map: string; pos: TilePos };

// Reply is the worker's answer. The looks are undefined if the service doesn't have them yet, and
// so is a tile's mesh if none of it has been explored.
export type Reply =
  | { kind: 'looks'; drawn: DrawnLooks | undefined }
  | { kind: 'tile'; pos: TilePos; mesh: Mesh | undefined }
  | { kind: 'failed'; request: Request; reason: string };

let looks: Looks | undefined;

self.onmessage = async ({ data: request }: MessageEvent<Request>) => {
  try {
    if (request.kind === 'looks') await sendLooks();
    else await sendTile(request.map, request.pos);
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
  const reply = await fetch(`/maps/${map}/tiles/${pos.x}/${pos.z}`);
  if (reply.status === 204) {
    send({ kind: 'tile', pos, mesh: undefined });
    return;
  }
  if (!reply.ok) throw new Error(`the service replied with ${reply.status}`);

  const mesh = buildMesh(readMessage(new Uint8Array(await reply.arrayBuffer())), pos, looks!);
  send({ kind: 'tile', pos, mesh }, [mesh.solid.buffer, mesh.translucent.buffer]);
}

// Moves what's in `transfer` to the page, instead of copying it
function send(reply: Reply, transfer: Transferable[] = []) {
  self.postMessage(reply, { transfer });
}
