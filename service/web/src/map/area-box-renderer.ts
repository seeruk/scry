import { TILE_WIDTH } from '../tile/mesh';
import {
  type Bounds, boundsOf, type ChunkHeights, distanceInto, type Edge, type Heights, heightsOf, type Outline, outlineOf,
} from './area-boxes';
import { type PlacedArea, rgbOf } from './areas';
import type { Camera, Ray, TileBox } from './camera';
import { AREA_EDGE, AREA_TINT } from './shaders';

// NO_GROUND is how high the top of an area with no blocks under it is, which is sea level
const NO_GROUND = 63;

// EDGE_WIDTH is how wide the edges of areas' boxes are, in CSS pixels, unless that's wider than a
// block
const EDGE_WIDTH = 2;

// How many numbers each corner has: where it is, which way it's moved, and its colour
const CORNER_NUMBERS = 10;

// Corner is a corner of a box's triangles: where it is, measured from the boxes' origin, and which
// way it's moved by the width of the boxes' edges
type Corner = [x: number, y: number, z: number, growX: number, growY: number, growZ: number];

// Quad is four corners, in order around a four-sided part of a box
type Quad = [Corner, Corner, Corner, Corner];

// Box is an area as the blocks' views draw it: a lid over it, at the top of the blocks in it, with
// walls down to the bottom of them
interface Box {
  area: PlacedArea;
  bounds: Bounds;
  outline: Outline;
  colour: [red: number, green: number, blue: number];
  // heights is undefined if there are no blocks under it
  heights: Heights | undefined;
}

// AreaBoxRenderer draws the areas on a map as boxes, as high as the blocks in each of them go, from
// the tiles that are loaded
export class AreaBoxRenderer {
  private boxes: Box[] = [];
  private readonly tiles = new Set<ChunkHeights>();
  // outdated is whether the boxes' heights, and their corners on the graphics chip, are out of date
  private outdated = false;
  // origin is the block the corners are measured from, and count how many corners there are
  private origin: [x: number, z: number] = [0, 0];
  private count = 0;
  private readonly corners: WebGLBuffer;
  private readonly vertexArray: WebGLVertexArrayObject;
  private readonly uniforms: Record<'matrix' | 'offset' | 'edgeWidth', WebGLUniformLocation | null>;

  // `program` is AREA_VERTEX_SHADER's and AREA_FRAGMENT_SHADER's
  constructor(private readonly gl: WebGL2RenderingContext, private readonly program: WebGLProgram) {
    this.uniforms = {
      matrix: gl.getUniformLocation(program, 'matrix'),
      offset: gl.getUniformLocation(program, 'offset'),
      edgeWidth: gl.getUniformLocation(program, 'edgeWidth'),
    };
    this.corners = gl.createBuffer();
    this.vertexArray = gl.createVertexArray();
    gl.bindVertexArray(this.vertexArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    const stride = CORNER_NUMBERS * Float32Array.BYTES_PER_ELEMENT;
    const attributes: [name: string, size: number, at: number][] = [['corner', 3, 0], ['grow', 3, 3], ['colour', 4, 6]];
    for (const [name, size, at] of attributes) {
      const location = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, at * Float32Array.BYTES_PER_ELEMENT);
    }
    gl.bindVertexArray(null);
  }

  // setAreas draws areas, from the next frame, in place of those that were drawn
  setAreas(areas: PlacedArea[]) {
    this.boxes = areas.map(area => ({
      area,
      bounds: boundsOf(area.area.rectangles),
      outline: outlineOf(area.area.rectangles),
      colour: rgbOf(area.colour).map(value => value / 255) as Box['colour'],
      heights: undefined,
    }));
    this.outdated = true;
  }

  // addTile and removeTile keep which tiles are loaded, which the boxes' heights come from
  addTile(tile: ChunkHeights) {
    this.tiles.add(tile);
    this.outdated = true;
  }

  removeTile(tile: ChunkHeights) {
    this.tiles.delete(tile);
    this.outdated = true;
  }

  // reaching gives the spaces of tiles, made taller where a box over them goes higher or lower than
  // their blocks
  reaching(tiles: readonly TileBox[]): TileBox[] {
    return tiles.map(tile => {
      let { bottom, top } = tile;
      for (const { bounds, heights } of this.boxes) {
        if (!isOverTile(bounds, tile)) continue;
        bottom = Math.min(bottom, heights?.bottom ?? NO_GROUND);
        top = Math.max(top, heights?.top ?? NO_GROUND);
      }
      return { pos: tile.pos, bottom, top };
    });
  }

  // areaAlong gives the area whose box a ray goes into first, and how far along the ray it does, if
  // it goes into any
  areaAlong(ray: Ray): { area: PlacedArea; distance: number } | undefined {
    let nearest: { area: PlacedArea; distance: number } | undefined;
    for (const { area, heights } of this.boxes) {
      const bottom = heights?.bottom ?? NO_GROUND, top = heights?.top ?? NO_GROUND;
      for (const [west, north, east, south] of area.area.rectangles) {
        const distance = distanceInto(ray, [west, bottom, north], [east + 1, top, south + 1]);
        if (distance !== undefined && distance < (nearest?.distance ?? Infinity)) nearest = { area, distance };
      }
    }
    return nearest;
  }

  // draw draws the boxes, tinting each pixel once at most, so where their walls and lids are in
  // front of each other, they look like one face. Their edges go first, so they're drawn over the
  // rest.
  draw(camera: Camera, matrix: Float32Array) {
    if (this.count === 0) return;
    const { gl } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uniforms.matrix, false, matrix);
    gl.uniform3f(this.uniforms.offset, ...camera.blockOffset(...this.origin));
    gl.uniform1f(this.uniforms.edgeWidth, Math.min(EDGE_WIDTH / camera.zoom, 1));
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    // They're drawn from both sides, and a tiny way in front of where they are, as they're in line
    // with the sides and tops of blocks
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -1);
    gl.bindVertexArray(this.vertexArray);
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    gl.bindVertexArray(null);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.STENCIL_TEST);
  }

  // updateIfOutdated works out the boxes' heights again, if the areas or tiles have changed since
  // they last were, and gives the graphics chip their corners: all the edges, then the rest
  updateIfOutdated() {
    if (!this.outdated) return;
    this.outdated = false;
    for (const box of this.boxes) box.heights = heightsOf(box.area.area.rectangles, this.tiles);
    const first = this.boxes[0]?.bounds;
    this.origin = first ? [first[0], first[1]] : [0, 0];
    const edges: number[] = [], faces: number[] = [];
    for (const box of this.boxes) {
      this.addWalls(edges, faces, box);
      this.addLid(edges, faces, box);
    }
    this.count = (edges.length + faces.length) / CORNER_NUMBERS;
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...edges, ...faces]), gl.STATIC_DRAW);
  }

  // Adds the corners of a box's walls, one along each edge, if there are blocks under it. Each wall
  // has a strip along its bottom and down each of its ends, like the edges around the lid, so every
  // edge of the box stands out.
  private addWalls(edges: number[], faces: number[], { outline, colour, heights }: Box) {
    if (!heights) return;
    const { bottom, top } = heights;
    for (const { from, to } of outline.edges) {
      const [fromX, fromZ] = this.fromOrigin(from), [toX, toZ] = this.fromOrigin(to);
      const alongX = Math.sign(toX - fromX), alongZ = Math.sign(toZ - fromZ);
      addQuad(faces, [colour, AREA_TINT], [
        [fromX, bottom, fromZ, 0, 0, 0], [toX, bottom, toZ, 0, 0, 0],
        [toX, top, toZ, 0, 0, 0], [fromX, top, fromZ, 0, 0, 0],
      ]);
      addQuad(edges, [colour, AREA_EDGE], [
        [fromX, bottom, fromZ, 0, 0, 0], [toX, bottom, toZ, 0, 0, 0],
        [toX, bottom, toZ, 0, 1, 0], [fromX, bottom, fromZ, 0, 1, 0],
      ]);
      addQuad(edges, [colour, AREA_EDGE], [
        [fromX, bottom, fromZ, 0, 0, 0], [fromX, bottom, fromZ, alongX, 0, alongZ],
        [fromX, top, fromZ, alongX, 0, alongZ], [fromX, top, fromZ, 0, 0, 0],
      ]);
      addQuad(edges, [colour, AREA_EDGE], [
        [toX, bottom, toZ, -alongX, 0, -alongZ], [toX, bottom, toZ, 0, 0, 0],
        [toX, top, toZ, 0, 0, 0], [toX, top, toZ, -alongX, 0, -alongZ],
      ]);
    }
  }

  // Adds the corners of a box's lid, tinted all over, with a strip along each edge
  private addLid(edges: number[], faces: number[], { outline, colour, heights }: Box) {
    const y = heights?.top ?? NO_GROUND;
    for (const [west, north, east, south] of outline.fills) {
      const [x1, z1] = this.fromOrigin([west, north]), [x2, z2] = this.fromOrigin([east, south]);
      const fill: Quad = [[x1, y, z1, 0, 0, 0], [x2, y, z1, 0, 0, 0], [x2, y, z2, 0, 0, 0], [x1, y, z2, 0, 0, 0]];
      addQuad(faces, [colour, AREA_TINT], fill);
    }
    for (const edge of outline.edges) addQuad(edges, [colour, AREA_EDGE], this.edgeStrip(edge, y));
  }

  // Gives the corners of the strip along an edge, which is moved inwards by the edges' width. Where
  // the outline turns into the area, it goes on past the edge's end, to fill the inside corner.
  private edgeStrip({ from, to, inward: [inX, inZ], turns }: Edge, y: number): Quad {
    const alongX = Math.sign(to[0] - from[0]), alongZ = Math.sign(to[1] - from[1]);
    const [fromX, fromZ] = this.fromOrigin(from), [toX, toZ] = this.fromOrigin(to);
    const startX = turns[0] ? -alongX : 0, startZ = turns[0] ? -alongZ : 0;
    const endX = turns[1] ? alongX : 0, endZ = turns[1] ? alongZ : 0;
    return [
      [fromX, y, fromZ, startX, 0, startZ],
      [toX, y, toZ, endX, 0, endZ],
      [toX, y, toZ, endX + inX, 0, endZ + inZ],
      [fromX, y, fromZ, startX + inX, 0, startZ + inZ],
    ];
  }

  // Gives where a block's corner is from the boxes' origin
  private fromOrigin([x, z]: [number, number]): [x: number, z: number] {
    return [x - this.origin[0], z - this.origin[1]];
  }
}

// Gives whether any of some bounds are over a tile
function isOverTile([west, north, east, south]: Bounds, { pos }: TileBox): boolean {
  const tileWest = pos.x * TILE_WIDTH, tileNorth = pos.z * TILE_WIDTH;
  return west < tileWest + TILE_WIDTH && east > tileWest && north < tileNorth + TILE_WIDTH && south > tileNorth;
}

// Adds two triangles to corners, which fill a quad, in a colour
function addQuad(corners: number[], [[red, green, blue], alpha]: [Box['colour'], number], [a, b, c, d]: Quad) {
  for (const corner of [a, b, c, a, c, d]) corners.push(...corner, red, green, blue, alpha);
}
