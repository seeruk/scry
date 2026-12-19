import type { ReliefPos } from '../relief/relief';
import type { TilePos } from '../tile/mesh';
import type { WorldStatus } from './status';

// How long to wait before opening a stream again if the service refused it, in milliseconds
const RETRY_DELAY = 10_000;

// Change is some of a map's tiles, or some of its reliefs, that have changed
export type Change =
  | { kind: 'tiles'; map: string; positions: TilePos[] }
  | { kind: 'reliefs'; map: string; positions: ReliefPos[] };

// ChangeEvent is a change as the service sends it, with the level that reliefs are at
interface ChangeEvent {
  map: string;
  level?: number;
  positions: [number, number][];
}

// ChangeStream follows the changes to a world's tiles, reliefs, status, banners, and mods' layers,
// from the service. Once it's opened again after it's closed, it's told what changed in between
// first.
export class ChangeStream {
  private source: EventSource | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  // seen is the last ID it's had, which says when the service last told it of a change. Changes
  // that it's catching up on have none.
  private seen: string | undefined;

  // `receive` is given each change, and `receiveStatus` the status whenever it changes.
  // `receiveConnected` is told when it's connected to the service, and when it's lost the
  // connection. `bannersChanged` and `layersChanged` are told when the banners or mods' layers may
  // have changed, which includes while it wasn't connected.
  constructor(
    private readonly world: string,
    private readonly receive: (change: Change) => void,
    private readonly receiveStatus: (status: WorldStatus) => void,
    private readonly receiveConnected: (connected: boolean) => void,
    private readonly bannersChanged: () => void,
    private readonly layersChanged: () => void,
  ) {}

  // open starts following the changes, if it isn't already
  open() {
    if (this.source || this.retryTimer) return;
    const since = this.seen === undefined ? '' : `?since=${this.seen}`;
    const source = new EventSource(`/worlds/${this.world}/events${since}`);
    source.addEventListener('ready', event => {
      this.see(event);
      this.bannersChanged();
      this.layersChanged();
    });
    source.addEventListener('banners', () => this.bannersChanged());
    source.addEventListener('layers', () => this.layersChanged());
    source.addEventListener('tiles', event => this.receive(readChange('tiles', this.see(event))));
    source.addEventListener('reliefs', event => this.receive(readChange('reliefs', this.see(event))));
    source.addEventListener('status', event => this.receiveStatus(JSON.parse(event.data) as WorldStatus));
    source.addEventListener('open', () => this.receiveConnected(true));
    // Browsers reconnect by themselves, unless the service refused it
    source.addEventListener('error', () => {
      this.receiveConnected(false);
      if (source.readyState === EventSource.CLOSED) this.openLater();
    });
    this.source = source;
  }

  // close stops following the changes
  close() {
    this.source?.close();
    this.source = undefined;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  // Keeps the ID of an event that's been had, if it has one, and gives what it says
  private see(event: MessageEvent<string>): ChangeEvent {
    if (event.lastEventId) this.seen = event.lastEventId;
    return JSON.parse(event.data) as ChangeEvent;
  }

  private openLater() {
    this.close();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.open();
    }, RETRY_DELAY);
  }
}

// readChange gives the change an event says, of a kind
export function readChange(kind: Change['kind'], { map, level = 0, positions }: ChangeEvent): Change {
  if (kind === 'tiles') return { kind, map, positions: positions.map(([x, z]) => ({ x, z })) };
  return { kind, map, positions: positions.map(([x, z]) => ({ level, x, z })) };
}
