import type { Mesh, TilePos } from '../tile/mesh';
import type { Camera } from './camera';
import type { DrawnTile, Renderer } from './renderer';

// How many tiles can be on their way at once
const MAX_LOADING = 6;

// How much to keep on the graphics chip, in bytes, unless there's more on the screen. A tile's
// about 2 MB.
const MAX_BYTES = 256 * 1024 * 1024;

// How long to wait before asking for a tile that failed again, in milliseconds
const RETRY_DELAY = 10_000;

// Before a tile's loaded, it's taken to go between these. The whole height of the world would load
// a lot more that's off the screen, for the few mountains that are higher.
const LIKELY_BOTTOM = 30;
const LIKELY_TOP = 200;

// Tiles has the tiles that are near the camera, and loads more as it moves
export class Tiles {
  // Tiles that are loading, or have nothing to draw, are here without a DrawnTile
  private readonly tiles = new Map<string, DrawnTile | undefined>();
  private loading = 0;
  private bytes = 0;

  // `request` asks for a tile, which has to lead to `add` or `retryLater`
  constructor(private readonly renderer: Renderer, private readonly request: (pos: TilePos) => void) {}

  // loadInView asks for the tiles that are missing from the screen, from its middle out
  loadInView(camera: Camera) {
    if (this.loading >= MAX_LOADING) return;
    for (const pos of camera.tilesInView(LIKELY_BOTTOM, LIKELY_TOP)) {
      if (this.tiles.has(keyOf(pos))) continue;
      this.tiles.set(keyOf(pos), undefined);
      this.loading++;
      this.request(pos);
      if (this.loading >= MAX_LOADING) return;
    }
  }

  // add keeps a tile that was asked for, which has no mesh if none of it has been explored
  add(pos: TilePos, mesh: Mesh | undefined) {
    this.loading--;
    if (!mesh) return;
    const tile = this.renderer.add(pos, mesh);
    this.tiles.set(keyOf(pos), tile);
    this.bytes += tile.bytes;
  }

  // retryLater has a tile that failed be asked for again, by calling `retry` once it can be
  retryLater(pos: TilePos, retry: () => void) {
    this.loading--;
    setTimeout(() => {
      this.tiles.delete(keyOf(pos));
      retry();
    }, RETRY_DELAY);
  }

  // inView lists the loaded tiles that are on the screen
  inView(camera: Camera): DrawnTile[] {
    return this.drawn().filter(tile => camera.canSee(tile.pos, tile.bottom, tile.top));
  }

  // forgetFurthest removes tiles that are off the screen until there's room for more
  forgetFurthest(camera: Camera) {
    if (this.bytes <= MAX_BYTES) return;
    const hidden = this.drawn()
      .filter(tile => !camera.canSee(tile.pos, Math.min(tile.bottom, LIKELY_BOTTOM), Math.max(tile.top, LIKELY_TOP)))
      .sort((a, b) => camera.distance(b.pos) - camera.distance(a.pos));
    for (const tile of hidden) {
      if (this.bytes <= MAX_BYTES) return;
      this.renderer.remove(tile);
      this.tiles.delete(keyOf(tile.pos));
      this.bytes -= tile.bytes;
    }
  }

  private drawn(): DrawnTile[] {
    return [...this.tiles.values()].filter(tile => tile !== undefined);
  }
}

function keyOf(pos: TilePos): string {
  return `${pos.x},${pos.z}`;
}
