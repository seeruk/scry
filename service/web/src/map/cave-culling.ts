import { SIDE_STEPS } from '../looks/faces';
import { sectionOf, TILE_CHUNKS, type TilePos } from '../tile/mesh';
import type { Camera } from './camera';

const DOWN = 0;
const UP = 1;
const SECTIONS_PER_LAYER = TILE_CHUNKS * TILE_CHUNKS;

// CulledTile is what cave culling needs of a tile, besides its passages: where it is, and how many
// sections high it is
export interface CulledTile {
  pos: TilePos;
  layers: number;
}

// Searched is a tile that's in the search
interface Searched {
  tile: CulledTile;
  // passages are the passages through each of its sections, as `tilePassages` gives them
  passages: Uint8Array;
  // entered has a bit for each side of each section that the search has come in through
  entered: Uint8Array;
  // changes counts the changes to `entered`
  changes: number;
  // next has the tile next to it along each of its sides, in the order of SIDES, if there's one
  next: (Searched | undefined)[];
}

// CaveCulling finds which sections of a map's tiles the camera could see into, as the game's cave
// culling does. The camera looks in through the top of each tile, and through each side that faces
// it where there's no tile, or the tile there isn't as high. From there, it only searches away from
// the camera, and on through a section's sides only where its passages join them to the side it
// came in through. A section's seen if the search reaches it.
//
// It searches again from the start when the sides that face the camera change. When tiles are
// added or removed, it only searches on from what's changed, which can leave some sections seen
// that a new search wouldn't, but never the other way round.
export class CaveCulling {
  private readonly tiles = new Map<string, Searched>();
  // away has the sides that face away from the camera, in the order of SIDES
  private away: number[] = [];
  // Each step is a tile, then a section in it and the side it came in through, as
  // `section * 8 + side`
  private readonly stepTiles: Searched[] = [];
  private readonly steps: number[] = [];

  // lookFrom searches again if the sides that face the camera have changed
  lookFrom(camera: Camera) {
    const away = [0, 1, 2, 3, 4, 5].filter(side => camera.canSeeFacing(SIDE_STEPS[side ^ 1]!));
    if (away.length === this.away.length && away.every((side, i) => side === this.away[i])) return;
    this.away = away;
    for (const searched of this.tiles.values()) {
      searched.entered.fill(0);
      searched.changes++;
    }
    for (const searched of this.tiles.values()) this.lookInto(searched);
    this.search();
  }

  // add has the search reach into a tile, from what's around it, through `passages`, as
  // `tilePassages` gives them
  add(tile: CulledTile, passages: Uint8Array) {
    const searched: Searched = {
      tile, passages, entered: new Uint8Array(tile.layers * SECTIONS_PER_LAYER), changes: 0, next: [],
    };
    this.tiles.set(keyOf(tile.pos), searched);
    SIDE_STEPS.forEach(([x, , z], side) => {
      const next = this.tiles.get(keyOf({ x: tile.pos.x + x, z: tile.pos.z + z }));
      if (!next || (x === 0 && z === 0)) return;
      searched.next[side] = next;
      next.next[side ^ 1] = searched;
      this.searchOnFromSide(next, side ^ 1);
    });
    this.lookInto(searched);
    this.search();
  }

  // remove takes a tile out of the search, which the camera then looks into its neighbours from
  remove(tile: CulledTile) {
    const searched = this.tiles.get(keyOf(tile.pos));
    if (searched?.tile !== tile) return;
    this.tiles.delete(keyOf(tile.pos));
    searched.next.forEach((next, side) => {
      if (!next) return;
      next.next[side ^ 1] = undefined;
      this.lookIntoSide(next, side ^ 1);
    });
    this.search();
  }

  // seenIn gives whether the search has reached each of a tile's sections, as nonzero, by the
  // number `sectionOf` gives it, or undefined if the tile isn't in the search
  seenIn(tile: CulledTile): Uint8Array | undefined {
    return this.tiles.get(keyOf(tile.pos))?.entered;
  }

  // changesTo counts the changes to what's seen in a tile, so what's worked out from it can be kept
  // until it changes again
  changesTo(tile: CulledTile): number {
    return this.tiles.get(keyOf(tile.pos))?.changes ?? 0;
  }

  // Has the camera look into a tile through its top, and its sides that face it
  private lookInto(searched: Searched) {
    const { layers } = searched.tile;
    if (layers === 0) return;
    for (let column = 0; column < SECTIONS_PER_LAYER; column++) {
      this.enter(searched, (layers - 1) * SECTIONS_PER_LAYER + column, UP);
    }
    for (const side of this.away) {
      if (side !== DOWN && side !== UP) this.lookIntoSide(searched, side ^ 1);
    }
  }

  // Has the camera look into a tile through one of its sides, other than its top or bottom, if the
  // side faces it, above any tile next to it there
  private lookIntoSide(searched: Searched, side: number) {
    if (!this.away.includes(side ^ 1)) return;
    const lowest = searched.next[side]?.tile.layers ?? 0;
    for (let layer = lowest; layer < searched.tile.layers; layer++) {
      for (let along = 0; along < TILE_CHUNKS; along++) this.enter(searched, sectionOnSide(layer, side, along), side);
    }
  }

  // Searches on from the sections on one side of a tile, to reach the tile next to it there
  private searchOnFromSide(searched: Searched, side: number) {
    for (let layer = 0; layer < searched.tile.layers; layer++) {
      for (let along = 0; along < TILE_CHUNKS; along++) {
        const section = sectionOnSide(layer, side, along);
        for (let cameFrom = 0; cameFrom < 6; cameFrom++) {
          if (!(searched.entered[section]! >> cameFrom & 1)) continue;
          this.stepTiles.push(searched);
          this.steps.push(section * 8 + cameFrom);
        }
      }
    }
  }

  private enter(searched: Searched, section: number, side: number) {
    if (searched.entered[section]! >> side & 1) return;
    searched.entered[section]! |= 1 << side;
    searched.changes++;
    this.stepTiles.push(searched);
    this.steps.push(section * 8 + side);
  }

  private search() {
    while (this.steps.length > 0) {
      const searched = this.stepTiles.pop()!, step = this.steps.pop()!;
      const section = step >> 3, joined = searched.passages[section * 6 + (step & 7)]!;
      for (const side of this.away) {
        if (!(joined >> side & 1)) continue;
        const [stepX, stepY, stepZ] = SIDE_STEPS[side]!;
        const x = section % TILE_CHUNKS + stepX, z = Math.floor(section / TILE_CHUNKS) % TILE_CHUNKS + stepZ;
        const layer = Math.floor(section / SECTIONS_PER_LAYER) + stepY;
        const inTile = x >= 0 && x < TILE_CHUNKS && z >= 0 && z < TILE_CHUNKS;
        const next = inTile ? searched : searched.next[side];
        // Past the top of a tile is the sky, which the camera looks in from anyway
        if (!next || layer < 0 || layer >= next.tile.layers) continue;
        const wrap = (along: number) => (along + TILE_CHUNKS) % TILE_CHUNKS;
        this.enter(next, sectionOf(wrap(x), layer, wrap(z)), side ^ 1);
      }
    }
  }
}

function keyOf({ x, z }: TilePos): string {
  return `${x},${z}`;
}

// Gives a section in a layer of a tile that's on one of its sides, other than its top or bottom,
// by how far along that side it is
function sectionOnSide(layer: number, side: number, along: number): number {
  const [x, , z] = SIDE_STEPS[side]!;
  const edge = (step: number) => step < 0 ? 0 : TILE_CHUNKS - 1;
  return sectionOf(x === 0 ? along : edge(x), layer, z === 0 ? along : edge(z));
}
