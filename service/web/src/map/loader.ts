// How many can be on their way at once
const MAX_LOADING = 6;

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
// for more as they come into view
export class Loader<Pos, Drawn extends Loaded<Pos>> {
  // Squares that are loading are here as undefined
  private readonly squares = new Map<string, Drawn | typeof UNEXPLORED | undefined>();
  private loading = 0;
  private bytes = 0;

  // `request` asks for a square, which has to lead to `add` or `retryLater`. Once there's more than
  // `maxBytes`, squares are removed from the graphics chip with `remove`.
  constructor(
    private readonly keyOf: (pos: Pos) => string,
    private readonly request: (pos: Pos) => void,
    private readonly remove: (drawn: Drawn) => void,
    private readonly maxBytes: number,
  ) {}

  // load asks for the squares that are missing, in the order they're given
  load(wanted: Pos[]) {
    for (const pos of wanted) {
      if (this.loading >= MAX_LOADING) return;
      if (this.squares.has(this.keyOf(pos))) continue;
      this.squares.set(this.keyOf(pos), undefined);
      this.loading++;
      this.request(pos);
    }
  }

  // add keeps a square that was asked for, which has nothing to draw if none of it's been explored
  add(pos: Pos, drawn: Drawn | undefined) {
    this.loading--;
    this.squares.set(this.keyOf(pos), drawn ?? UNEXPLORED);
    if (!drawn) return;
    this.bytes += drawn.bytes;
  }

  // retryLater has a square that failed be asked for again, by calling `retry` once it can be
  retryLater(pos: Pos, retry: () => void) {
    this.loading--;
    setTimeout(() => {
      this.squares.delete(this.keyOf(pos));
      retry();
    }, RETRY_DELAY);
  }

  // get gives a square that's been loaded, or undefined if it hasn't been yet
  get(pos: Pos): Drawn | typeof UNEXPLORED | undefined {
    return this.squares.get(this.keyOf(pos));
  }

  // drawn lists the squares that are ready to draw
  drawn(): Drawn[] {
    return [...this.squares.values()].filter(drawn => drawn !== undefined && drawn !== UNEXPLORED);
  }

  // removeAll removes every square from the graphics chip, once the loader's no longer needed
  removeAll() {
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
}
