import type { Reply, Request } from '../tile/worker';

// The most workers that tiles are built in at once, and on devices that are low on memory. Each
// keeps its own copy of how everything looks, which is tens of megabytes.
const MAX_WORKERS = 4;
const MAX_WORKERS_LOW_ON_MEMORY = 2;

// Workers shares tiles out between a pool of workers, to whichever has the fewest left to build.
// The first also does everything else, so only it gets what the graphics chip needs.
export class Workers {
  private readonly workers: Worker[];
  // building has how many tiles each worker has been asked for that it hasn't replied about yet
  private readonly building: number[];

  // Starts `count` workers with `create`, and gives `receive` every reply from any of them
  constructor(count: number, create: () => Worker, receive: (reply: Reply) => void) {
    this.workers = Array.from({ length: count }, (_, i) => {
      const worker = create();
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (isAboutTile(data)) this.building[i]!--;
        receive(data);
      };
      return worker;
    });
    this.building = new Array<number>(count).fill(0);
  }

  ask(request: Request) {
    if (request.kind !== 'tile') {
      this.workers[0]!.postMessage(request);
      return;
    }
    const least = this.building.indexOf(Math.min(...this.building));
    this.building[least]!++;
    this.workers[least]!.postMessage(request);
  }
}

// workerCount gives how many workers to build tiles in: one for each core but the page's, up to
// the most for the device's memory
export function workerCount(cores: number, isLowOnMemory: boolean): number {
  return Math.min(Math.max(cores - 1, 1), isLowOnMemory ? MAX_WORKERS_LOW_ON_MEMORY : MAX_WORKERS);
}

function isAboutTile(reply: Reply): boolean {
  return reply.kind === 'tile' || (reply.kind === 'failed' && reply.request.kind === 'tile');
}
