import type { TilePos } from '../tile/mesh';
import type { BuiltTile } from '../tile/worker';
import type { Camera } from './camera';
import { CaveCulling } from './cave-culling';
import { Loader } from './loader';
import { isLowOnMemory } from './memory';
import type { DrawnTile, Renderer } from './renderer';

// How much to keep on the graphics chip, in bytes, unless there's more that's near enough to the
// screen to keep anyway. Devices that are low on memory keep half as much. A tile's about 3 MB.
const MAX_BYTES = 256 * 1024 * 1024;

// How far past the screen's edges tiles are loaded, as a share of the way from its middle to its
// edges, so a little more's ready as the camera moves
const MARGIN = 0.2;

// Before a tile's loaded, it's taken to go between these. The whole height of the world would load
// a lot more that's off the screen, for the few mountains that are higher.
const LIKELY_BOTTOM = 30;
const LIKELY_TOP = 200;

// Tiles has the tiles that are near the camera, and loads more as it moves
export class Tiles {
  // caves is undefined if its tiles aren't culled
  readonly caves: CaveCulling | undefined;
  private readonly loader: Loader<TilePos, DrawnTile>;

  // `request` asks for a tile, which has to lead to `add` or `retryLater`, with at most
  // `maxLoading` on their way at once. `drop` asks to drop a tile that's no longer wanted, which
  // has to lead to `forgetDropped`, or to `add` or `retryLater` if it's too late to. If `culled`,
  // tiles are only drawn where cave culling sees, so they have to be added with their passages.
  constructor(
    private readonly renderer: Renderer,
    request: (pos: TilePos) => void,
    drop: (pos: TilePos) => void,
    maxLoading: number,
    culled: boolean,
  ) {
    this.caves = culled ? new CaveCulling() : undefined;
    const remove = (tile: DrawnTile) => {
      this.caves?.remove(tile);
      renderer.remove(tile);
    };
    const maxBytes = isLowOnMemory() ? MAX_BYTES / 2 : MAX_BYTES;
    this.loader = new Loader(({ x, z }) => `${x},${z}`, request, remove, maxLoading, maxBytes, drop);
  }

  // loadInView asks for the tiles that are missing from the screen, from its middle out, then those
  // just past its edges, and to drop those that are loading but are no longer in either
  loadInView(camera: Camera) {
    this.loader.load([
      ...camera.tilesInView(LIKELY_BOTTOM, LIKELY_TOP),
      ...camera.tilesInView(LIKELY_BOTTOM, LIKELY_TOP, MARGIN),
    ]);
  }

  // add keeps a tile that was asked for, which is undefined if none of it has been explored
  add(pos: TilePos, tile: BuiltTile | undefined) {
    const drawn = tile && this.renderer.add(pos, tile);
    this.loader.add(pos, drawn);
    if (drawn && tile.passages) this.caves?.add(drawn, tile.passages);
  }

  // outdate has a tile that's changed loaded again once it's near the screen, and drawn as it was
  // until it's ready
  outdate(pos: TilePos) {
    this.loader.outdate(pos);
  }

  // forgetDropped forgets a tile that was dropped before it was built, so it can be asked for again
  forgetDropped(pos: TilePos) {
    this.loader.forgetDropped(pos);
  }

  // removeAll removes every one of its tiles from the graphics chip, and asks to drop those that
  // are loading, once they're no longer needed
  removeAll() {
    this.loader.removeAll();
  }

  // retryLater has a tile that failed to be asked for again, by calling `retry` once it can be
  retryLater(pos: TilePos, retry: () => void) {
    this.loader.retryLater(pos, retry);
  }

  // inView lists the loaded tiles that are on the screen
  inView(camera: Camera): DrawnTile[] {
    return this.loader.drawn().filter(tile => camera.canSee(tile.pos, tile.bottom, tile.top));
  }

  // forgetFurthest removes tiles until there's room for more, leaving those that would be on the
  // screen or just past its edges if the camera turned, so turning doesn't load them again
  forgetFurthest(camera: Camera) {
    const isNear = (tile: DrawnTile) =>
      camera.canSeeTurned(tile.pos, Math.min(tile.bottom, LIKELY_BOTTOM), Math.max(tile.top, LIKELY_TOP), MARGIN);
    this.loader.forget(this.loader.drawn()
      .filter(tile => !isNear(tile))
      .sort((a, b) => camera.distance(b.pos) - camera.distance(a.pos)));
  }
}
