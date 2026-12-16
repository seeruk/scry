// How long to wait before asking for one that failed again, in milliseconds
const RETRY_DELAY = 10_000;

// Loaded is something that's ready on the graphics chip, for a square of a map
export interface Loaded<Pos> {
  pos: Pos;
  bytes: number;
}

// UNEXPLORED is what's kept for a square that has nothing explored in it
export const UNEXPLORED = 'unexplored';

// Loader keeps squares of a map that have been loaded onto the graphics chip, e.g. tiles, and asks
// for more as they come into view, a few at a time
export class Loader<Pos, Drawn extends Loaded<Pos>> {
  // Squares that are loading are here as undefined
  private readonly squares = new Map<string, Drawn | typeof UNEXPLORED | undefined>();
  // loading has the squares that are on their way, by their keys, and dropping has the keys of
  // those that have been asked to be dropped
  private readonly loading = new Map<string, Pos>();
  private readonly dropping = new Set<string>();
  private bytes = 0;

  // `request` asks for a square, which has to lead to `add` or `retryLater`, with at most
  // `maxLoading` on their way at once. Once there's more than `maxBytes`, squares are removed from
  // the graphics chip with `remove`. `drop`, if there is one, asks to drop a square that's loading
  // but no longer wanted, which has to lead to `forgetDropped`, or to `add` or `retryLater` if it's
  // too late to.
  constructor(
    private readonly keyOf: (pos: Pos) => string,
    private readonly request: (pos: Pos) => void,
    private readonly remove: (drawn: Drawn) => void,
    private readonly maxLoading: number,
    private readonly maxBytes: number,
    private readonly drop?: (pos: Pos) => void,
  ) {}

  // load asks for the squares that are missing, in the order they're given, and to drop those that
  // are loading but aren't given, if they can be dropped
  load(wanted: Pos[]) {
    if (this.drop) this.dropUnwanted(wanted, this.drop);
    for (const pos of wanted) {
      if (this.loading.size >= this.maxLoading) return;
      const key = this.keyOf(pos);
      if (this.squares.has(key)) continue;
      this.squares.set(key, undefined);
      this.loading.set(key, pos);
      this.request(pos);
    }
  }

  // add keeps a square that was asked for, which has nothing to draw if none of it's been explored
  add(pos: Pos, drawn: Drawn | undefined) {
    const key = this.keyOf(pos);
    this.loading.delete(key);
    this.dropping.delete(key);
    this.squares.set(key, drawn ?? UNEXPLORED);
    if (!drawn) return;
    this.bytes += drawn.bytes;
  }

  // retryLater has a square that failed be asked for again, by calling `retry` once it can be
  retryLater(pos: Pos, retry: () => void) {
    const key = this.keyOf(pos);
    this.loading.delete(key);
    this.dropping.delete(key);
    setTimeout(() => {
      this.squares.delete(key);
      retry();
    }, RETRY_DELAY);
  }

  // forgetDropped forgets a square that was dropped before it loaded, so it can be asked for again
  forgetDropped(pos: Pos) {
    const key = this.keyOf(pos);
    if (!this.dropping.delete(key)) return;
    this.loading.delete(key);
    this.squares.delete(key);
  }

  // get gives a square that's been loaded, or undefined if it hasn't been yet
  get(pos: Pos): Drawn | typeof UNEXPLORED | undefined {
    return this.squares.get(this.keyOf(pos));
  }

  // drawn lists the squares that are ready to draw
  drawn(): Drawn[] {
    return [...this.squares.values()].filter(drawn => drawn !== undefined && drawn !== UNEXPLORED);
  }

  // removeAll removes every square from the graphics chip, and asks to drop those that are loading,
  // if they can be dropped, once the loader's no longer needed
  removeAll() {
    if (this.drop) this.dropUnwanted([], this.drop);
    for (const drawn of this.drawn()) this.remove(drawn);
  }

  // forget removes squares from the graphics chip, in the order they're given, until there's room
  // for more
  forget(unwanted: Drawn[]) {
    for (const drawn of unwanted) {
      if (this.bytes <= this.maxBytes) return;
      this.remove(drawn);
      this.squares.delete(this.keyOf(drawn.pos));
      this.bytes -= drawn.bytes;
    }
  }

  private dropUnwanted(wanted: Pos[], drop: (pos: Pos) => void) {
    const keys = new Set(wanted.map(this.keyOf));
    for (const [key, pos] of this.loading) {
      if (keys.has(key) || this.dropping.has(key)) continue;
      this.dropping.add(key);
      drop(pos);
    }
  }
}
