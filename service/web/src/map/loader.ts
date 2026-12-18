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
  // outdated has the squares that have changed since they were loaded, by their keys, which are
  // drawn as they were until they've loaded again. changedWhileLoading has the keys of those that
  // changed while they were on their way, and resting those that failed to load again, until they
  // can be asked for again.
  private readonly outdated = new Map<string, Pos>();
  private readonly changedWhileLoading = new Set<string>();
  private readonly resting = new Set<string>();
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

  // load asks for the squares that are missing, in the order they're given, then those that have
  // changed, and to drop those that are loading but aren't given, if they can be dropped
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
    for (const pos of wanted) {
      if (this.loading.size >= this.maxLoading) return;
      const key = this.keyOf(pos);
      if (!this.outdated.has(key) || this.loading.has(key) || this.resting.has(key)) continue;
      this.loading.set(key, pos);
      this.request(pos);
    }
  }

  // outdate has a square that's changed loaded again once it's wanted, and drawn as it was until
  // then. One with nothing explored is forgotten, so it's asked for again like a new one.
  outdate(pos: Pos) {
    const key = this.keyOf(pos);
    const square = this.squares.get(key);
    if (this.loading.has(key)) this.changedWhileLoading.add(key);
    else if (square === UNEXPLORED) this.squares.delete(key);
    else if (square) this.outdated.set(key, pos);
  }

  // add keeps a square that was asked for, which has nothing to draw if none of it's been explored,
  // in place of the one that was there
  add(pos: Pos, drawn: Drawn | undefined) {
    const key = this.keyOf(pos);
    this.loading.delete(key);
    this.dropping.delete(key);
    this.outdated.delete(key);
    const before = this.squares.get(key);
    if (before && before !== UNEXPLORED) {
      this.remove(before);
      this.bytes -= before.bytes;
    }
    this.squares.set(key, drawn ?? UNEXPLORED);
    if (drawn) this.bytes += drawn.bytes;
    if (this.changedWhileLoading.delete(key)) this.outdate(pos);
  }

  // retryLater has a square that failed to be asked for again, by calling `retry` once it can be.
  // One that had changed is drawn as it was until then.
  retryLater(pos: Pos, retry: () => void) {
    const key = this.keyOf(pos);
    this.loading.delete(key);
    this.dropping.delete(key);
    this.changedWhileLoading.delete(key);
    const wasLoaded = this.outdated.has(key);
    if (wasLoaded) this.resting.add(key);
    setTimeout(() => {
      if (wasLoaded) this.resting.delete(key);
      else this.squares.delete(key);
      retry();
    }, RETRY_DELAY);
  }

  // forgetDropped forgets a square that was dropped before it loaded, so it can be asked for again.
  // One that had changed is drawn as it was until then.
  forgetDropped(pos: Pos) {
    const key = this.keyOf(pos);
    if (!this.dropping.delete(key)) return;
    this.loading.delete(key);
    this.changedWhileLoading.delete(key);
    if (!this.outdated.has(key)) this.squares.delete(key);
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
  // for more. Those that are loading again are kept, as they'd be asked for twice otherwise.
  forget(unwanted: Drawn[]) {
    for (const drawn of unwanted) {
      if (this.bytes <= this.maxBytes) return;
      const key = this.keyOf(drawn.pos);
      if (this.loading.has(key)) continue;
      this.remove(drawn);
      this.squares.delete(key);
      this.outdated.delete(key);
      this.resting.delete(key);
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
