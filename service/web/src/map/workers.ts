import { tileKey, type TilePos } from '../tile/mesh';
import type { Reply, Request } from '../tile/worker';

// The most workers that tiles are built in at once, and on devices that are low on memory. Each
// keeps its own copy of how everything looks, which is tens of megabytes.
const MAX_WORKERS = 4;
const MAX_WORKERS_LOW_ON_MEMORY = 2;

// How many tiles each worker is given at once: one it's building, and one waiting, which is fetched
// while the first is built
const TILES_EACH = 2;

// Workers shares tiles out between a pool of workers, to whichever has the fewest left to build.
// The first also does everything else, so only it gets what the graphics chip needs.
export class Workers {
  private readonly workers: Worker[];
  // building has how many tiles each worker has been asked for that it hasn't replied about yet
  private readonly building: number[];
  // workerOf has which worker each of those tiles is in, by `tileKey`
  private readonly workerOf = new Map<string, number>();

  // Starts `count` workers with `create`, and gives `receive` every reply from any of them
  constructor(count: number, create: () => Worker, receive: (reply: Reply) => void) {
    this.workers = Array.from({ length: count }, (_, i) => {
      const worker = create();
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        const tile = tileOf(data);
        if (tile) {
          this.building[i]!--;
          this.workerOf.delete(tileKey(tile.world, tile.map, tile.pos));
        }
        receive(data);
      };
      return worker;
    });
    this.building = new Array<number>(count).fill(0);
  }

  // tilesAtOnce is how many tiles to ask for at once, so each worker has one it's building, and one
  // waiting
  get tilesAtOnce(): number {
    return this.workers.length * TILES_EACH;
  }

  // ask sends a request to a worker: a tile to whichever has the fewest left to build, a request to
  // drop one to the worker it's in, if it's in one still, and anything else to the first
  ask(request: Request) {
    if (request.kind === 'tile') {
      const least = this.building.indexOf(Math.min(...this.building));
      this.building[least]!++;
      this.workerOf.set(tileKey(request.world, request.map, request.pos), least);
      this.workers[least]!.postMessage(request);
      return;
    }
    if (request.kind === 'drop') {
      const worker = this.workerOf.get(tileKey(request.world, request.map, request.pos));
      if (worker !== undefined) this.workers[worker]!.postMessage(request);
      return;
    }
    this.workers[0]!.postMessage(request);
  }
}

// workerCount gives how many workers to build tiles in: one for each core but the page's, up to
// the most for the device's memory
export function workerCount(cores: number, isLowOnMemory: boolean): number {
  return Math.min(Math.max(cores - 1, 1), isLowOnMemory ? MAX_WORKERS_LOW_ON_MEMORY : MAX_WORKERS);
}

// tileOf gives the tile that a reply is the last about, if it's about one
function tileOf(reply: Reply): { world: string; map: string; pos: TilePos } | undefined {
  if (reply.kind === 'tile' || reply.kind === 'dropped') return reply;
  if (reply.kind === 'failed' && reply.request.kind === 'tile') return reply.request;
  return undefined;
}
