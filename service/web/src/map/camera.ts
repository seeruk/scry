import { MAX_LEVEL, RELIEF_WIDTH, type ReliefPos } from '../relief/relief';
import { TILE_WIDTH, type TilePos } from '../tile/mesh';

// MIN_ZOOM and MAX_ZOOM limit how wide a block is, in CSS pixels. At MIN_ZOOM, a lot of the map can
// be seen at once, and reliefs are only drawn from the lowest few levels.
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 48;

// MIN_RELIEF_ZOOM and MAX_RELIEF_ZOOM limit a Camera's `reliefZoom`, and DEFAULT_RELIEF_ZOOM is
// where it starts
export const MIN_RELIEF_ZOOM = 1.5;
export const MAX_RELIEF_ZOOM = 8;
export const DEFAULT_RELIEF_ZOOM = 2.5;

// From this many times a Camera's `reliefZoom` out to it, the camera tips over until it's looking
// straight down
const TIP_RANGE = 2.4;

// GROUND is sea level, which is the middle of what most maps show
export const GROUND = 63;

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
// anticlockwise. Its pitch is how far down it looks, up to a right angle, before it's tipped over
// further by zooming out.
export interface Angle {
  yaw: number;
  pitch: number;
}

// nextCorner gives the yaw that looks from the next corner after `yaw`, going up if `direction` is
// 1, or down if it's -1. A yaw that's already at a corner goes on to the one after it.
export function nextCorner(yaw: number, direction: 1 | -1): number {
  const quarter = Math.PI / 2;
  // Corners are a quarter apart, starting at an eighth. Being a tiny way off one, e.g. from
  // rounding, counts as being at it.
  const corners = (yaw - Math.PI / 4) / quarter;
  const corner = direction === 1 ? Math.floor(corners + 1e-6) + 1 : Math.ceil(corners - 1e-6) - 1;
  return corner * quarter + Math.PI / 4;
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
  // reliefZoom is how far out blocks are drawn. Any further out, there's too much to draw as
  // blocks, so the map's drawn from its reliefs, from straight above.
  reliefZoom = DEFAULT_RELIEF_ZOOM;

  // isFlat is whether the map's drawn from its reliefs, as it's too far out for blocks
  isFlat(): boolean {
    return this.zoom <= this.reliefZoom;
  }

  // isTipping is whether the camera's tipped over by how far it's zoomed out, and still drawing
  // blocks
  isTipping(): boolean {
    return this.zoom < this.reliefZoom * TIP_RANGE && !this.isFlat();
  }

  // reliefLevel is the level of reliefs to draw at a zoom, or the camera's by default, with pixels
  // about as wide as a CSS pixel or wider
  reliefLevel(zoom = this.zoom): number {
    return clamp(Math.ceil(-Math.log2(zoom) - 1e-9), 0, MAX_LEVEL);
  }

  // pan moves the map across the screen by some pixels
  pan(right: number, down: number) {
    const across = right / this.zoom;
    const along = down / this.zoom / Math.sin(this.tippedPitch());
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    this.moveTo(this.x - across * cos - along * sin, this.z + across * sin - along * cos);
  }

  moveTo(x: number, z: number) {
    this.x = clamp(x, -FURTHEST, FURTHEST);
    this.z = clamp(z, -FURTHEST, FURTHEST);
  }

  // zoomBy zooms in by a factor, or out if it's under 1. What's at the height `around` at a point
  // on the screen stays there, even as the camera tips over, which is the only time the height
  // matters. The point's measured from the screen's middle.
  zoomBy(factor: number, right = 0, down = 0, around = GROUND) {
    const across = right / (this.width / 2), up = -down / (this.height / 2);
    const before = this.groundAt(across, up, around);
    this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const after = this.groundAt(across, up, around);
    this.moveTo(this.x + before.x - after.x, this.z + before.z - after.z);
  }

  // turnTo turns the camera to an angle, around what's at the height `around` at a point on the
  // screen, so that stays there. The point's measured from the screen's middle.
  turnTo({ yaw, pitch }: Angle, right = 0, down = 0, around = GROUND) {
    const across = right / (this.width / 2), up = -down / (this.height / 2);
    const before = this.groundAt(across, up, around);
    this.yaw = yaw;
    this.pitch = pitch;
    const after = this.groundAt(across, up, around);
    this.moveTo(this.x + before.x - after.x, this.z + before.z - after.z);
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

  // pixelMatrix is `matrix`, magnified so that the pixel at a point on the screen fills all of it.
  // The point's measured from the screen's middle, in CSS pixels.
  pixelMatrix(tiles: readonly TileBox[], right: number, down: number): Float32Array {
    const matrix = this.matrix(tiles);
    for (const i of [0, 4, 8]) matrix[i]! *= this.width;
    for (const i of [1, 5, 9]) matrix[i]! *= this.height;
    matrix[12] = -2 * right;
    matrix[13] = 2 * down;
    return matrix;
  }

  // centreOn moves the camera so that a point in the world is in the middle of the screen
  centreOn(x: number, y: number, z: number) {
    const pitch = this.tippedPitch();
    const along = -Math.cos(pitch) * (y - GROUND) / Math.sin(pitch);
    this.moveTo(x + along * Math.sin(this.yaw), z + along * Math.cos(this.yaw));
  }

  // screenPointOf gives where a point in the world is on the screen, measured from its middle in
  // CSS pixels
  screenPointOf(x: number, y: number, z: number): [right: number, down: number] {
    const { right, up } = this.axes();
    const from = this.fromMiddle(x, y, z);
    return [dot(right, from) * this.zoom, -dot(up, from) * this.zoom];
  }

  // towards gives how far a point in the world is towards the visitor, in blocks, from the block
  // in the middle of the screen at sea level
  towards(x: number, y: number, z: number): number {
    return dot(this.axes().back, this.fromMiddle(x, y, z));
  }

  // Gives how far a point in the world is from the block in the middle of the screen at sea level
  private fromMiddle(x: number, y: number, z: number): Axis {
    return [x - this.x, y - GROUND, z - this.z];
  }

  // rayAt gives the line through the world that's seen at a point on the screen, measured from its
  // middle in CSS pixels. It goes away from the visitor, from where it's as far towards them as the
  // block in the middle of the screen at sea level.
  rayAt(right: number, down: number): Ray {
    const { right: across, up, back } = this.axes();
    const sideways = right / this.zoom, upwards = -down / this.zoom;
    const from: Axis = [
      this.x + across[0] * sideways + up[0] * upwards,
      GROUND + across[1] * sideways + up[1] * upwards,
      this.z + across[2] * sideways + up[2] * upwards,
    ];
    return { from, way: [-back[0], -back[1], -back[2]] };
  }

  // columnAt gives the column of blocks at a point on the screen, measured from its middle in CSS
  // pixels, when the camera's looking straight down
  columnAt(right: number, down: number): { x: number; z: number } {
    const { x, z } = this.groundAt(right / (this.width / 2), -down / (this.height / 2), GROUND);
    return { x: Math.floor(x), z: Math.floor(z) };
  }

  // Finds how far the tiles go towards the visitor, with room for models that stick out of them
  private depths(tiles: readonly TileBox[], back: Axis): [furthest: number, nearest: number] {
    if (tiles.length === 0) return [-1, 1];
    let furthest = Infinity, nearest = -Infinity;
    for (const { pos, bottom, top } of tiles) {
      const [lowest, highest] = this.span(back, squareOfTile(pos), bottom, top);
      furthest = Math.min(furthest, lowest - MODEL_REACH);
      nearest = Math.max(nearest, highest + MODEL_REACH);
    }
    return [furthest, nearest];
  }

  // canSeeFacing is whether faces that point along `normal` face the camera, rather than away from
  // it. It's the same wherever they are, as the camera has no perspective. Faces that are edge-on
  // cover nothing, so being a tiny way off it, e.g. from rounding, counts as facing away.
  canSeeFacing(normal: Axis): boolean {
    const { back } = this.axes();
    return normal[0] * back[0] + normal[1] * back[1] + normal[2] * back[2] > 1e-9;
  }

  // offset is how far a tile's corner is from the camera's position, at a Y of 0
  offset(pos: TilePos): [x: number, y: number, z: number] {
    return this.offsetOf(squareOfTile(pos));
  }

  // reliefOffset is how far a relief's corner is from the camera's position, at a Y of 0
  reliefOffset(pos: ReliefPos): [x: number, y: number, z: number] {
    return this.offsetOf(squareOfRelief(pos));
  }

  // blockOffset is how far a block's north-western corner is from the camera's position, at a Y
  // of 0
  blockOffset(x: number, z: number): [x: number, y: number, z: number] {
    return [x - this.x, -GROUND, z - this.z];
  }

  private offsetOf({ west, north }: Square): [x: number, y: number, z: number] {
    return this.blockOffset(west, north);
  }

  // canSee is whether any of a tile could be on the screen, if it goes from `bottom` to `top`. It's
  // sometimes true for one that's just past a corner of the screen. `margin` is how far past the
  // screen's edges also counts, as a share of the way from its middle to its edges.
  canSee(pos: TilePos, bottom: number, top: number, margin = 0): boolean {
    return this.canSeeSquare(squareOfTile(pos), bottom, top, margin);
  }

  // canSeeChunk is whether any of a chunk could be on the screen, if its blocks go from `bottom` to
  // `top`, with room for models that stick out of them. `x` and `z` are where it is in the tile at
  // `pos`, in chunks. With a `pixel`, it's whether any of it could be at that pixel, measured from
  // the screen's middle in CSS pixels.
  canSeeChunk(
    pos: TilePos, x: number, z: number, bottom: number, top: number, pixel?: [right: number, down: number],
  ): boolean {
    const { west, north } = squareOfTile(pos);
    const square = {
      west: west + x * 16 - MODEL_REACH, north: north + z * 16 - MODEL_REACH, width: 16 + 2 * MODEL_REACH,
    };
    const area = pixel ? { right: pixel[0], down: pixel[1], width: 1, height: 1 } : this.screen(0);
    return this.covers(area, square, bottom - MODEL_REACH, top + MODEL_REACH);
  }

  // canSeeTurned is whether any of a tile could be on the screen, or past its edges by `margin`, if
  // the camera turned round to any yaw, and the tile goes from `bottom` to `top`
  canSeeTurned(pos: TilePos, bottom: number, top: number, margin = 0): boolean {
    const corners = this.cornersOnGround(bottom, top, margin);
    const reach = Math.max(...corners.map(({ x, z }) => Math.hypot(x - this.x, z - this.z)));
    const { west, north, width } = squareOfTile(pos);
    const nearestX = clamp(this.x, west, west + width), nearestZ = clamp(this.z, north, north + width);
    return Math.hypot(nearestX - this.x, nearestZ - this.z) <= reach;
  }

  // canSeeRelief is whether any of a relief could be on the screen, when the camera's looking down
  canSeeRelief(pos: ReliefPos): boolean {
    return this.canSeeSquare(squareOfRelief(pos), GROUND, GROUND, 0);
  }

  private canSeeSquare(square: Square, bottom: number, top: number, margin: number): boolean {
    return this.covers(this.screen(margin), square, bottom, top);
  }

  // Gives the screen, past its edges by `margin`, which is a share of the way from its middle to
  // its edges
  private screen(margin: number): ScreenArea {
    return { right: 0, down: 0, width: this.width * (1 + margin), height: this.height * (1 + margin) };
  }

  // Finds whether any of a square of the map could be in an area of the screen, if it goes from
  // `bottom` to `top`
  private covers(area: ScreenArea, square: Square, bottom: number, top: number): boolean {
    const { right, up } = this.axes();
    const overlaps = (axis: Axis, middle: number, size: number) => {
      const [lowest, highest] = this.span(axis, square, bottom, top);
      const from = (middle - size / 2) / this.zoom, to = (middle + size / 2) / this.zoom;
      return lowest < to && highest > from;
    };
    return overlaps(right, area.right, area.width) && overlaps(up, -area.down, area.height);
  }

  // Finds how far a square of the map goes along an axis, from the camera's position, in blocks, if
  // it goes from `bottom` to `top`
  private span(axis: Axis, square: Square, bottom: number, top: number): [lowest: number, highest: number] {
    const [x, y, z] = this.offsetOf(square);
    const half = square.width / 2;
    const middle = axis[0] * (x + half) + axis[1] * (y + (bottom + top) / 2) + axis[2] * (z + half);
    const reach = (Math.abs(axis[0]) + Math.abs(axis[2])) * half + Math.abs(axis[1]) * (top - bottom) / 2;
    return [middle - reach, middle + reach];
  }

  // tilesInView lists every tile that's on the screen, or past its edges by `margin` as `canSee`
  // has it, if they go from `bottom` to `top`, with the closest to the middle first
  tilesInView(bottom: number, top: number, margin = 0): TilePos[] {
    return this.squaresInView(TILE_WIDTH, bottom, top, margin)
      .filter(pos => this.canSee(pos, bottom, top, margin))
      .sort((a, b) => this.distance(a) - this.distance(b));
  }

  // reliefsInView lists every relief at a level that's on the screen when the camera's looking
  // down, with the closest to the middle first
  reliefsInView(level: number): ReliefPos[] {
    return this.squaresInView(RELIEF_WIDTH * 2 ** level, GROUND, GROUND, 0)
      .map(({ x, z }) => ({ level, x, z }))
      .filter(pos => this.canSeeRelief(pos))
      .sort((a, b) => this.reliefDistance(a) - this.reliefDistance(b));
  }

  // Lists the squares of a width that the screen's corners are in, past its edges by `margin`, and
  // every one between them
  private squaresInView(width: number, bottom: number, top: number, margin: number): { x: number; z: number }[] {
    const corners = this.cornersOnGround(bottom, top, margin);
    const squares = [];
    const xs = corners.map(corner => Math.floor(corner.x / width));
    const zs = corners.map(corner => Math.floor(corner.z / width));
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
      for (let z = Math.min(...zs); z <= Math.max(...zs); z++) squares.push({ x, z });
    }
    return squares;
  }

  // distance is how far a tile's middle is from the camera's position, in blocks
  distance(pos: TilePos): number {
    return this.distanceTo(squareOfTile(pos));
  }

  // nearness is how far a tile's middle is towards the camera, along the way it looks, so a tile
  // further away has less
  nearness(pos: TilePos): number {
    const { back } = this.axes();
    const square = squareOfTile(pos);
    const [x, , z] = this.offsetOf(square);
    return (x + square.width / 2) * back[0] + (z + square.width / 2) * back[2];
  }

  // reliefDistance is how far a relief's middle is from the camera's position, in blocks
  reliefDistance(pos: ReliefPos): number {
    return this.distanceTo(squareOfRelief(pos));
  }

  private distanceTo(square: Square): number {
    const [x, , z] = this.offsetOf(square);
    return Math.hypot(x + square.width / 2, z + square.width / 2);
  }

  // Finds where the screen's corners, past its edges by `margin`, are at `bottom` and `top`
  private cornersOnGround(bottom: number, top: number, margin: number): { x: number; z: number }[] {
    const out = 1 + margin;
    return [bottom, top].flatMap(y => [-out, out].flatMap(right => [-out, out].map(up => this.groundAt(right, up, y))));
  }

  // Finds what's at a height at a point on the screen, which goes from -1 to 1 each way
  private groundAt(right: number, up: number, y: number): { x: number; z: number } {
    const across = right * this.width / 2 / this.zoom;
    const pitch = this.tippedPitch();
    const along = (up * this.height / 2 / this.zoom - Math.cos(pitch) * (y - GROUND)) / Math.sin(pitch);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    return { x: this.x + across * cos - along * sin, z: this.z - across * sin - along * cos };
  }

  // Which way is right, up, and towards the visitor on the screen
  private axes(): { right: Axis; up: Axis; back: Axis } {
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const pitch = this.tippedPitch();
    const down = Math.sin(pitch), level = Math.cos(pitch);
    return {
      right: [cos, 0, -sin],
      up: [-down * sin, level, -down * cos],
      back: [level * sin, down, level * cos],
    };
  }

  // tipped is how far the camera's tipped over towards looking straight down, from 0 before it
  // starts to 1 where the map's drawn from its reliefs. It's measured by how many times it's been
  // zoomed out, so it's even under the visitor's fingers.
  tipped(): number {
    const tipped = clamp(Math.log(this.reliefZoom * TIP_RANGE / this.zoom) / Math.log(TIP_RANGE), 0, 1);
    return tipped * tipped * (3 - 2 * tipped);
  }

  // Finds how far down the camera looks, which is its pitch until it's tipping over
  private tippedPitch(): number {
    return this.pitch + (Math.PI / 2 - this.pitch) * this.tipped();
  }
}

export type Axis = readonly [x: number, y: number, z: number];

// Ray is a line through the world, from a point, going one way. `way` is a block long, so a point
// on the ray is `from` plus `way` times how far along it the point is, in blocks.
export interface Ray {
  from: Axis;
  way: Axis;
}

// ScreenArea is a rectangle on the screen, from its middle, in CSS pixels
interface ScreenArea {
  right: number;
  down: number;
  width: number;
  height: number;
}

// Square is a square of a map, in blocks
interface Square {
  west: number;
  north: number;
  width: number;
}

function squareOfTile({ x, z }: TilePos): Square {
  return { west: x * TILE_WIDTH, north: z * TILE_WIDTH, width: TILE_WIDTH };
}

function squareOfRelief({ level, x, z }: ReliefPos): Square {
  const width = RELIEF_WIDTH * 2 ** level;
  return { west: x * width, north: z * width, width };
}

function dot(a: Axis, b: Axis): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function clamp(value: number, lowest: number, highest: number): number {
  return Math.min(highest, Math.max(lowest, value));
}
