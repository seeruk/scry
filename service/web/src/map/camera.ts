import { TILE_WIDTH, type TilePos } from '../tile/mesh';

// MIN_ZOOM and MAX_ZOOM limit how wide a block is, in CSS pixels. Any further out, there's too much
// to draw as blocks.
export const MIN_ZOOM = 2.5;
export const MAX_ZOOM = 48;

// Sea level, which is the middle of what most maps show
const GROUND = 63;

// The game doesn't let anyone go any further than this
const FURTHEST = 30_000_000;

// How far a model can stick out of its block, which the game allows up to a block each way
const MODEL_REACH = 1;

// TileBox is the space that a tile's blocks are in, from the bottom of the lowest to the top of the
// highest
export interface TileBox {
  pos: TilePos;
  bottom: number;
  top: number;
}

// Angle is which way the camera looks, in radians. Its yaw is 0 with north at the top, and goes
// anticlockwise. Its pitch is how far down it looks, up to a right angle.
export interface Angle {
  yaw: number;
  pitch: number;
}

// Camera looks at a map without any perspective, from wherever it's been moved to
export class Camera {
  // x and z are the block in the middle of the screen, at sea level
  x = 0;
  z = 0;
  // zoom is how wide a block is, in CSS pixels
  zoom = 6;
  yaw = 0;
  pitch = Math.PI / 2;
  // width and height are the screen's, in CSS pixels
  width = 1;
  height = 1;

  // pan moves the map across the screen by some pixels
  pan(right: number, down: number) {
    const across = right / this.zoom;
    const along = down / this.zoom / Math.sin(this.pitch);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    this.moveTo(this.x - across * cos - along * sin, this.z + across * sin - along * cos);
  }

  moveTo(x: number, z: number) {
    this.x = clamp(x, -FURTHEST, FURTHEST);
    this.z = clamp(z, -FURTHEST, FURTHEST);
  }

  // zoomBy zooms in by a factor, or out if it's under 1. What's at a point on the screen stays
  // there, which is measured from the screen's middle.
  zoomBy(factor: number, right = 0, down = 0) {
    const before = this.zoom;
    const after = clamp(before * factor, MIN_ZOOM, MAX_ZOOM);
    const moved = before / after - 1;
    this.pan(right * moved, down * moved);
    this.zoom = after;
  }

  // matrix turns positions into where they are on the screen, for WebGL. The positions are from the
  // camera's own, as they'd be too big to be exact far from the middle of the world. Its depths
  // only go from the nearest of the tiles to the furthest, so that faces very close together are
  // kept in order.
  matrix(tiles: readonly TileBox[]): Float32Array {
    const { right, up, back } = this.axes();
    const x = 2 * this.zoom / this.width, y = 2 * this.zoom / this.height;
    const [furthest, nearest] = this.depths(tiles, back);
    const z = 2 / (furthest - nearest), shift = (nearest + furthest) / (nearest - furthest);
    return new Float32Array([
      right[0] * x, up[0] * y, back[0] * z, 0,
      right[1] * x, up[1] * y, back[1] * z, 0,
      right[2] * x, up[2] * y, back[2] * z, 0,
      0, 0, shift, 1,
    ]);
  }

  // Finds how far the tiles go towards the visitor, with room for models that stick out of them
  private depths(tiles: readonly TileBox[], back: Axis): [furthest: number, nearest: number] {
    if (tiles.length === 0) return [-1, 1];
    let furthest = Infinity, nearest = -Infinity;
    for (const tile of tiles) {
      const [lowest, highest] = this.span(back, tile);
      furthest = Math.min(furthest, lowest - MODEL_REACH);
      nearest = Math.max(nearest, highest + MODEL_REACH);
    }
    return [furthest, nearest];
  }

  // offset is how far a tile's corner is from the camera's position, at a Y of 0
  offset(pos: TilePos): [x: number, y: number, z: number] {
    return [pos.x * TILE_WIDTH - this.x, -GROUND, pos.z * TILE_WIDTH - this.z];
  }

  // canSee is whether any of a tile could be on the screen, if it goes from `bottom` to `top`. It's
  // sometimes true for one that's just past a corner of the screen.
  canSee(pos: TilePos, bottom: number, top: number): boolean {
    const { right, up } = this.axes();
    const overlaps = (axis: Axis, screen: number) => {
      const [lowest, highest] = this.span(axis, { pos, bottom, top });
      return lowest < screen / 2 / this.zoom && highest > -screen / 2 / this.zoom;
    };
    return overlaps(right, this.width) && overlaps(up, this.height);
  }

  // Finds how far a tile goes along an axis, from the camera's position, in blocks
  private span(axis: Axis, { pos, bottom, top }: TileBox): [lowest: number, highest: number] {
    const [x, y, z] = this.offset(pos);
    const middle = axis[0] * (x + TILE_WIDTH / 2) + axis[1] * (y + (bottom + top) / 2) + axis[2] * (z + TILE_WIDTH / 2);
    const reach = (Math.abs(axis[0]) + Math.abs(axis[2])) * TILE_WIDTH / 2 + Math.abs(axis[1]) * (top - bottom) / 2;
    return [middle - reach, middle + reach];
  }

  // tilesInView lists every tile that's on the screen, if they go from `bottom` to `top`, with the
  // closest to the middle first
  tilesInView(bottom: number, top: number): TilePos[] {
    const corners = [bottom, top].flatMap(y => [
      this.groundAt(-1, -1, y), this.groundAt(1, -1, y), this.groundAt(-1, 1, y), this.groundAt(1, 1, y),
    ]);
    const tiles: TilePos[] = [];
    const xs = corners.map(corner => Math.floor(corner.x / TILE_WIDTH));
    const zs = corners.map(corner => Math.floor(corner.z / TILE_WIDTH));
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
      for (let z = Math.min(...zs); z <= Math.max(...zs); z++) {
        if (this.canSee({ x, z }, bottom, top)) tiles.push({ x, z });
      }
    }
    return tiles.sort((a, b) => this.distance(a) - this.distance(b));
  }

  // distance is how far a tile's middle is from the camera's position, in blocks
  distance(pos: TilePos): number {
    const [x, , z] = this.offset(pos);
    return Math.hypot(x + TILE_WIDTH / 2, z + TILE_WIDTH / 2);
  }

  // Finds what's at a height at a point on the screen, which goes from -1 to 1 each way
  private groundAt(right: number, up: number, y: number): { x: number; z: number } {
    const across = right * this.width / 2 / this.zoom;
    const along = (up * this.height / 2 / this.zoom - Math.cos(this.pitch) * (y - GROUND)) / Math.sin(this.pitch);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    return { x: this.x + across * cos - along * sin, z: this.z - across * sin - along * cos };
  }

  // Which way is right, up, and towards the visitor on the screen
  private axes(): { right: Axis; up: Axis; back: Axis } {
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const down = Math.sin(this.pitch), level = Math.cos(this.pitch);
    return {
      right: [cos, 0, -sin],
      up: [-down * sin, level, -down * cos],
      back: [level * sin, down, level * cos],
    };
  }
}

type Axis = readonly [x: number, y: number, z: number];

export function clamp(value: number, lowest: number, highest: number): number {
  return Math.min(highest, Math.max(lowest, value));
}
