import { MAX_LEVEL, type Relief, reliefAbove, type ReliefPos, reliefsBelow } from '../relief/relief';
import type { Camera } from './camera';
import { Loader, UNEXPLORED } from './loader';
import type { DrawnRelief, Renderer, ReliefPart } from './renderer';

// How many levels down reliefs are looked for, to draw in place of one that's still loading
const LEVELS_BELOW = 2;

// How many reliefs can be on their way at once
const MAX_LOADING = 6;

// How much to keep on the graphics chip, in bytes, unless there's more on the screen. A relief's
// 96 KB.
const MAX_BYTES = 64 * 1024 * 1024;

// Reliefs has the reliefs that are near the camera, and loads more as it moves
export class Reliefs {
  private readonly loader: Loader<ReliefPos, DrawnRelief>;

  // `request` asks for a relief, which has to lead to `add` or `retryLater`
  constructor(private readonly renderer: Renderer, request: (pos: ReliefPos) => void) {
    this.loader = new Loader(
      ({ level, x, z }) => `${level},${x},${z}`, request, relief => renderer.removeRelief(relief),
      MAX_LOADING, MAX_BYTES,
    );
  }

  // loadInView asks for the reliefs at the camera's level that are missing from the screen, from
  // its middle out
  loadInView(camera: Camera) {
    this.loader.load(camera.reliefsInView(camera.reliefLevel()));
  }

  // loadForSwitch asks for the reliefs on the screen at the level the map switches to them at, so
  // they're there when it does. The ones at the level above go first, as they're fewer, and cover
  // the edges of the screen, which get further apart as the camera zooms out to the switch.
  loadForSwitch(camera: Camera) {
    const level = camera.reliefLevel(camera.reliefZoom);
    this.loader.load([...camera.reliefsInView(level + 1), ...camera.reliefsInView(level)]);
  }

  // add keeps a relief that was asked for, which is undefined if none of it has been explored
  add(pos: ReliefPos, relief: Relief | undefined) {
    this.loader.add(pos, relief && this.renderer.addRelief(pos, relief));
  }

  // outdate has a relief that's changed loaded again once it's on the screen, and drawn as it was
  // until it's ready
  outdate(pos: ReliefPos) {
    this.loader.outdate(pos);
  }

  // removeAll removes every one of its reliefs from the graphics chip, once they're no longer needed
  removeAll() {
    this.loader.removeAll();
  }

  // retryLater has a relief that failed to be asked for again, by calling `retry` once it can be
  retryLater(pos: ReliefPos, retry: () => void) {
    this.loader.retryLater(pos, retry);
  }

  // inView lists the parts of reliefs to draw for those on the screen at the camera's level. One
  // that's still loading has the part of the nearest relief above it that's loaded drawn instead,
  // or if none is, the reliefs below it that are, so what was drawn before stays until it's loaded.
  inView(camera: Camera): ReliefPart[] {
    return camera.reliefsInView(camera.reliefLevel()).flatMap(pos => {
      const over = this.loadedOver(pos);
      if (over === UNEXPLORED) return [];
      if (over) return [{ relief: over, part: pos }];
      return this.loadedBelow(pos, LEVELS_BELOW).map(relief => ({ relief, part: relief.pos }));
    });
  }

  // Finds the relief at a position, or the nearest one above it if it's still loading. It's
  // unexplored if the first that's been loaded is, and there's none if nothing above has loaded.
  private loadedOver(pos: ReliefPos): DrawnRelief | typeof UNEXPLORED | undefined {
    for (let over = pos; over.level <= MAX_LEVEL; over = reliefAbove(over)) {
      const loaded = this.loader.get(over);
      if (loaded) return loaded;
    }
    return undefined;
  }

  // Finds the reliefs below a position that have loaded, up to `levels` levels down, taking each
  // one over those below it
  private loadedBelow(pos: ReliefPos, levels: number): DrawnRelief[] {
    if (levels === 0 || pos.level === 0) return [];
    return reliefsBelow(pos).flatMap(below => {
      const loaded = this.loader.get(below);
      if (loaded === UNEXPLORED) return [];
      if (loaded) return [loaded];
      return this.loadedBelow(below, levels - 1);
    });
  }

  // forgetFurthest removes reliefs that aren't drawn until there's room for more
  forgetFurthest(camera: Camera) {
    const drawn = new Set(this.inView(camera).map(({ relief }) => relief));
    this.loader.forget(this.loader.drawn()
      .filter(relief => !drawn.has(relief))
      .sort((a, b) => camera.reliefDistance(b.pos) - camera.reliefDistance(a.pos)));
  }
}
