import { MAX_LEVEL, type Relief, reliefAbove, type ReliefPos } from '../relief/relief';
import type { Camera } from './camera';
import { Loader, UNEXPLORED } from './loader';
import type { DrawnRelief, Renderer, ReliefPart } from './renderer';

// How much to keep on the graphics chip, in bytes, unless there's more on the screen. A relief's
// 96 KB.
const MAX_BYTES = 64 * 1024 * 1024;

// Reliefs has the reliefs that are near the camera, and loads more as it moves
export class Reliefs {
  private readonly loader: Loader<ReliefPos, DrawnRelief>;

  // `request` asks for a relief, which has to lead to `add` or `retryLater`
  constructor(private readonly renderer: Renderer, request: (pos: ReliefPos) => void) {
    this.loader = new Loader(
      ({ level, x, z }) => `${level},${x},${z}`, request, relief => renderer.removeRelief(relief), MAX_BYTES);
  }

  // loadInView asks for the reliefs at the camera's level that are missing from the screen, from
  // its middle out
  loadInView(camera: Camera) {
    this.loader.load(camera.reliefsInView(camera.reliefLevel()));
  }

  // add keeps a relief that was asked for, which is undefined if none of it has been explored
  add(pos: ReliefPos, relief: Relief | undefined) {
    this.loader.add(pos, relief && this.renderer.addRelief(pos, relief));
  }

  // removeAll removes every one of its reliefs from the graphics chip, once they're no longer needed
  removeAll() {
    this.loader.removeAll();
  }

  // retryLater has a relief that failed be asked for again, by calling `retry` once it can be
  retryLater(pos: ReliefPos, retry: () => void) {
    this.loader.retryLater(pos, retry);
  }

  // inView lists the parts of reliefs to draw for those on the screen at the camera's level. One
  // that's still loading has the part of the nearest relief above it that's loaded drawn instead.
  inView(camera: Camera): ReliefPart[] {
    return camera.reliefsInView(camera.reliefLevel())
      .map(pos => ({ relief: this.loadedOver(pos), part: pos }))
      .filter((part): part is ReliefPart => part.relief !== undefined);
  }

  // Finds the relief at a position, or the nearest one above it if it's still loading. There's none
  // if it's unexplored, or nothing above it has loaded either.
  private loadedOver(pos: ReliefPos): DrawnRelief | undefined {
    for (let over = pos; over.level <= MAX_LEVEL; over = reliefAbove(over)) {
      const loaded = this.loader.get(over);
      if (loaded === UNEXPLORED) return undefined;
      if (loaded) return loaded;
    }
    return undefined;
  }

  // forgetFurthest removes reliefs that aren't drawn until there's room for more
  forgetFurthest(camera: Camera) {
    const drawn = new Set(this.inView(camera).map(({ relief }) => relief));
    this.loader.forget(this.loader.drawn()
      .filter(relief => !drawn.has(relief))
      .sort((a, b) => camera.reliefDistance(b.pos) - camera.reliefDistance(a.pos)));
  }
}
