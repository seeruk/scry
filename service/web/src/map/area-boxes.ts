import { TILE_CHUNKS, TILE_WIDTH, type TilePos } from '../tile/mesh';
import type { Axis, Ray } from './camera';
import type { Rectangle } from './mod-layers';

// CHUNK_WIDTH is how wide a chunk is, in blocks
const CHUNK_WIDTH = 16;

// Bounds are the edges of a part of a map, in blocks, from the north-western corner of the first
// block to the south-eastern corner of the last
export type Bounds = [west: number, north: number, east: number, south: number];

// Edge is a straight part of an area's outline, from one corner to another, with the way into the
// area from it. Each of its ends `turns` if the outline turns into the area there, so another edge
// goes along the inside of this one's end.
export interface Edge {
  from: [x: number, z: number];
  to: [x: number, z: number];
  inward: [x: number, z: number];
  turns: [from: boolean, to: boolean];
}

// Outline is the shape of an area: the parts it fills, which don't overlap, and its edges, which go
// around the outside of it, and around any holes in it
export interface Outline {
  fills: Bounds[];
  edges: Edge[];
}

// Heights are how low and high the blocks in an area go, from the bottom of its lowest block to
// the top of its highest
export interface Heights {
  bottom: number;
  top: number;
}

// ChunkHeights are how low and high the blocks in each of a tile's chunks go, as a Mesh has them
export interface ChunkHeights {
  pos: TilePos;
  chunkBottoms: Int16Array;
  chunkTops: Int16Array;
}

// outlineOf gives the outline of the blocks that any of an area's rectangles cover. They're split
// along every rectangle's sides into cells, so it's quick however big they are.
export function outlineOf(rectangles: readonly Rectangle[]): Outline {
  const xs = sides(rectangles.flatMap(([west, , east]) => [west, east + 1]));
  const zs = sides(rectangles.flatMap(([, north, , south]) => [north, south + 1]));
  const cells = new Cells(xs, zs);
  for (const [west, north, east, south] of rectangles) {
    cells.fill(xs.indexOf(west), zs.indexOf(north), xs.indexOf(east + 1), zs.indexOf(south + 1));
  }
  return { fills: cells.fills(), edges: cells.edges() };
}

// heightsOf gives how low and high the blocks go in the chunks that are in an area, of those in the
// tiles, or undefined if none of them have any blocks
export function heightsOf(rectangles: readonly Rectangle[], tiles: Iterable<ChunkHeights>): Heights | undefined {
  let bottom = Infinity, top = -Infinity;
  for (const { pos, chunkBottoms, chunkTops } of tiles) {
    const west = pos.x * TILE_WIDTH, north = pos.z * TILE_WIDTH;
    if (!rectangles.some(rectangle => overlaps(rectangle, [west, north, west + TILE_WIDTH, north + TILE_WIDTH]))) {
      continue;
    }
    for (let z = 0; z < TILE_CHUNKS; z++) {
      for (let x = 0; x < TILE_CHUNKS; x++) {
        const at = z * TILE_CHUNKS + x, chunkBottom = chunkBottoms[at]!, chunkTop = chunkTops[at]!;
        // A chunk with no blocks has both as 0
        if (chunkBottom === 0 && chunkTop === 0) continue;
        const chunkWest = west + x * CHUNK_WIDTH, chunkNorth = north + z * CHUNK_WIDTH;
        const chunk: Bounds = [chunkWest, chunkNorth, chunkWest + CHUNK_WIDTH, chunkNorth + CHUNK_WIDTH];
        if (!rectangles.some(rectangle => overlaps(rectangle, chunk))) continue;
        bottom = Math.min(bottom, chunkBottom);
        top = Math.max(top, chunkTop);
      }
    }
  }
  return top === -Infinity ? undefined : { bottom, top };
}

// boundsOf gives the bounds of every block in an area's rectangles
export function boundsOf(rectangles: readonly Rectangle[]): Bounds {
  return [
    Math.min(...rectangles.map(([west]) => west)),
    Math.min(...rectangles.map(([, north]) => north)),
    Math.max(...rectangles.map(([, , east]) => east)) + 1,
    Math.max(...rectangles.map(([, , , south]) => south)) + 1,
  ];
}

// distanceInto gives how far along a ray it is to where it goes into a box, from `low` to `high`
// each way, or undefined if it misses it. The ray goes on both ways, so it can be less than 0.
export function distanceInto({ from, way }: Ray, low: Axis, high: Axis): number | undefined {
  let enters = -Infinity, leaves = Infinity;
  for (let i = 0; i < 3; i++) {
    if (way[i] === 0) {
      if (from[i]! < low[i]! || from[i]! > high[i]!) return undefined;
      continue;
    }
    const toLow = (low[i]! - from[i]!) / way[i]!, toHigh = (high[i]! - from[i]!) / way[i]!;
    enters = Math.max(enters, Math.min(toLow, toHigh));
    leaves = Math.min(leaves, Math.max(toLow, toHigh));
  }
  return enters <= leaves ? enters : undefined;
}

// Gives whether any of a rectangle's blocks are in some bounds
function overlaps([west, north, east, south]: Rectangle, bounds: Bounds): boolean {
  return west < bounds[2] && east + 1 > bounds[0] && north < bounds[3] && south + 1 > bounds[1];
}

// Gives each different side, from the lowest to the highest
function sides(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

// Cells are the parts of a map between the sides of an area's rectangles, `xs` and `zs`, and
// whether each is in the area
class Cells {
  private readonly across: number;
  private readonly down: number;
  private readonly inArea: Uint8Array;

  constructor(private readonly xs: number[], private readonly zs: number[]) {
    this.across = xs.length - 1;
    this.down = zs.length - 1;
    this.inArea = new Uint8Array(this.across * this.down);
  }

  // fill puts the cells from one to another in the area, by their places along each way, the
  // first included and the last not
  fill(fromX: number, fromZ: number, toX: number, toZ: number) {
    for (let z = fromZ; z < toZ; z++) this.inArea.fill(1, z * this.across + fromX, z * this.across + toX);
  }

  // fills gives the area's cells, joined along each row
  fills(): Bounds[] {
    const { xs, zs } = this;
    const fills: Bounds[] = [];
    for (let z = 0; z < this.down; z++) {
      for (let x = 0; x < this.across; x++) {
        if (!this.has(x, z)) continue;
        const start = x;
        while (this.has(x + 1, z)) x++;
        fills.push([xs[start]!, zs[z]!, xs[x + 1]!, zs[z + 1]!]);
      }
    }
    return fills;
  }

  // edges gives the edges between cells in the area and those that aren't, joining the ones in a
  // line that face the same way
  edges(): Edge[] {
    const edges: Edge[] = [];
    // Along the west and east sides of cells
    for (let x = 0; x <= this.across; x++) {
      this.addEdges(edges, this.down, z => this.sideFacing(x, z, x - 1, z), z => [this.xs[x]!, this.zs[z]!], false);
    }
    // Along their north and south sides
    for (let z = 0; z <= this.down; z++) {
      this.addEdges(edges, this.across, x => this.sideFacing(x, z, x, z - 1), x => [this.xs[x]!, this.zs[z]!], true);
    }
    return edges;
  }

  // Adds the edges along one line between cells, which has `length` cells along it, and goes along
  // x if `alongX`, or along z if not. `facing` gives which way into the area the side at each is,
  // as 1 or -1, or 0 if it isn't an edge, and `corner` the corner at the start of each.
  private addEdges(
    edges: Edge[], length: number, facing: (at: number) => number, corner: (at: number) => [number, number],
    alongX: boolean,
  ) {
    for (let at = 0; at < length; at++) {
      const way = facing(at);
      if (way === 0) continue;
      const start = at;
      while (at + 1 < length && facing(at + 1) === way) at++;
      const from = corner(start), to = corner(at + 1);
      const inward: [number, number] = alongX ? [0, way] : [way, 0];
      const turns: Edge['turns'] = [this.turnsAt(from, inward, alongX, -1), this.turnsAt(to, inward, alongX, 1)];
      edges.push({ from, to, inward, turns });
    }
  }

  // Gives which way into the area the side between two cells is: 1 if the first's in it and the
  // second's not, -1 if it's the other way around, and 0 if they're both in it or both not
  private sideFacing(x: number, z: number, otherX: number, otherZ: number): number {
    return Number(this.has(x, z)) - Number(this.has(otherX, otherZ));
  }

  // Gives whether the outline turns into the area at an edge's end, i.e. whether the cell past its
  // end, on its inside, is in the area. `along` is -1 for its start, and 1 for its end.
  private turnsAt([x, z]: [number, number], [inX, inZ]: [number, number], alongX: boolean, along: number): boolean {
    const pastX = x + (alongX ? along : 0) * 0.5 + inX * 0.5, pastZ = z + (alongX ? 0 : along) * 0.5 + inZ * 0.5;
    return this.has(cellAt(this.xs, pastX), cellAt(this.zs, pastZ));
  }

  // Gives whether a cell is in the area, which those past its edges aren't
  private has(x: number, z: number): boolean {
    return x >= 0 && x < this.across && z >= 0 && z < this.down && this.inArea[z * this.across + x] === 1;
  }
}

// Gives which cell a point's in along one way, or -1 if it's before the first
function cellAt(sides: number[], at: number): number {
  return sides.findLastIndex(side => side <= at);
}
