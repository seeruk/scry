import type { Mesh, TilePos } from '../tile/mesh';
import type { Camera } from './camera';
import { Loader } from './loader';
import type { DrawnTile, Renderer } from './renderer';

// How much to keep on the graphics chip, in bytes, unless there's more on the screen. A tile's
// about 2 MB.
const MAX_BYTES = 256 * 1024 * 1024;

// Before a tile's loaded, it's taken to go between these. The whole height of the world would load
// a lot more that's off the screen, for the few mountains that are higher.
const LIKELY_BOTTOM = 30;
const LIKELY_TOP = 200;

// Tiles has the tiles that are near the camera, and loads more as it moves
export class Tiles {
  private readonly loader: Loader<TilePos, DrawnTile>;

  // `request` asks for a tile, which has to lead to `add` or `retryLater`
  constructor(private readonly renderer: Renderer, request: (pos: TilePos) => void) {
    this.loader = new Loader(({ x, z }) => `${x},${z}`, request, tile => renderer.remove(tile), MAX_BYTES);
  }

  // loadInView asks for the tiles that are missing from the screen, from its middle out
  loadInView(camera: Camera) {
    this.loader.load(camera.tilesInView(LIKELY_BOTTOM, LIKELY_TOP));
  }

  // add keeps a tile that was asked for, which has no mesh if none of it has been explored
  add(pos: TilePos, mesh: Mesh | undefined) {
    this.loader.add(pos, mesh && this.renderer.add(pos, mesh));
  }

  // removeAll removes every one of its tiles from the graphics chip, once they're no longer needed
  removeAll() {
    this.loader.removeAll();
  }

  // retryLater has a tile that failed be asked for again, by calling `retry` once it can be
  retryLater(pos: TilePos, retry: () => void) {
    this.loader.retryLater(pos, retry);
  }

  // inView lists the loaded tiles that are on the screen
  inView(camera: Camera): DrawnTile[] {
    return this.loader.drawn().filter(tile => camera.canSee(tile.pos, tile.bottom, tile.top));
  }

  // forgetFurthest removes tiles that are off the screen until there's room for more
  forgetFurthest(camera: Camera) {
    this.loader.forget(this.loader.drawn()
      .filter(tile => !camera.canSee(tile.pos, Math.min(tile.bottom, LIKELY_BOTTOM), Math.max(tile.top, LIKELY_TOP)))
      .sort((a, b) => camera.distance(b.pos) - camera.distance(a.pos)));
  }
}
