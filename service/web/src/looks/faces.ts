import { type Cell, LAYER_SIZE } from './atlas';
import { type Corner, type Face, type Layer, SIDES, type Side, type Uv } from './asset-pack';

// FACE_TEXELS is how many sets of 4 numbers each face has in a FaceList's shapes: its first 4 have
// a corner's X, Y, and Z, then its U. The next has the corners' Vs, then where the texture starts
// in the atlas, its size, and its layer. The last has what its colour's multiplied by for the way
// it points, as the game shades each side, then 1 if it's a fluid's face, or 0 if not, and 2 zeros.
export const FACE_TEXELS = 7;

// MOST_FACES is the most faces a FaceList can have, so each one's index fits in 18 bits
export const MOST_FACES = 2 ** 18;

// INSIDE is the `cull` of a face that isn't against a side of its block
export const INSIDE = 6;

// ASKEW is the `facing` of a face that doesn't point straight along an axis, and FACINGS is how
// many `facing`s there are
export const ASKEW = 6;
export const FACINGS = 7;

// The game shades each side by a fixed amount, wherever the sun is
const shades: Record<Side, number> = { down: 0.5, up: 1, north: 0.8, south: 0.8, west: 0.6, east: 0.6 };

// SIDE_STEPS is the way that each side faces, as X, Y, and Z, in the order of SIDES
export const SIDE_STEPS: readonly (readonly [number, number, number])[] = [
  [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0],
];

// How close a face or corner has to be to a side of its block to be taken as on it. Fluids' faces
// are a little inside.
const ON_SIDE = 0.01;

// Smoothing is what's needed to blend light across a face that faces the same way as one of its
// block's sides, and darken its corners
export interface Smoothing {
  // side is the index in SIDES of the side it faces the same way as
  side: number;
  // onSide is whether it's on that side, so the space in front of it is the next block's, rather
  // than its own
  onSide: boolean;
  // corners has the way from the space in front to the spaces that meet at each corner, as X, Y,
  // and Z, each -1, 0, or 1. It's 0 for the way it faces, and for corners that aren't at an edge.
  corners: [number, number, number][];
}

// FaceLook is what's needed of a face to pick and colour it, where the rest is in the shapes
export interface FaceLook {
  // cull is the index in SIDES of the side that has to be visible for it to be, or INSIDE
  cull: number;
  // facing is the index in SIDES of the side that it points the same way as, or ASKEW
  facing: number;
  // tint is an index in the look's tints, or undefined if it isn't tinted
  tint: number | undefined;
  // upward is how much it faces up, from 0 for one that's upright or faces down, to 1 for one that
  // faces straight up
  upward: number;
  // fromAbove is how much of its block's square it covers when it's seen from above, which is 0 if
  // it faces sideways or down
  fromAbove: number;
  // top is how high its highest corner is, in blocks
  top: number;
  // smoothing is undefined for faces that don't face the same way as a side, e.g. a plant's, and
  // for those without ambient occlusion, which are lit evenly as they are in the game
  smoothing: Smoothing | undefined;
  // light is the least that it's lit by, from 0 to 15
  light: number;
  layer: Layer;
  isFluid: boolean;
}

// FaceList collects every face that blocks are made up of, so each can be drawn by its index
export class FaceList {
  readonly looks: FaceLook[] = [];
  private readonly numbers: number[] = [];

  constructor(private readonly cells: Cell[]) {}

  // add adds a face, which is a fluid's if `isFluid` is true, and gives its index
  add(face: Face, isFluid = false): number {
    if (this.looks.length === MOST_FACES) throw new Error(`there are more than ${MOST_FACES} faces`);
    const { corners, uvs } = face;
    const shade = face.shade ? shades[face.shade] : shadeFromAngle(corners);
    const cell = this.cells[face.texture]!;
    const u = (corner: number) => (cell.x + uvs[corner]![0] * cell.size) / LAYER_SIZE;
    const v = (corner: number) => (cell.y + uvs[corner]![1] * cell.size) / LAYER_SIZE;
    corners.forEach((corner, i) => this.numbers.push(...corner, u(i)));
    this.numbers.push(v(0), v(1), v(2), v(3));
    this.numbers.push(cell.x / LAYER_SIZE, cell.y / LAYER_SIZE, cell.size / LAYER_SIZE, cell.layer);
    this.numbers.push(shade, isFluid ? 1 : 0, 0, 0);

    return this.looks.push({
      cull: face.cull ? SIDES.indexOf(face.cull) : INSIDE,
      facing: facingOf(corners),
      tint: face.tint,
      upward: upwardOf(corners),
      fromAbove: areaFromAbove(corners),
      top: Math.max(...corners.map(([, y]) => y)),
      smoothing: face.ambientOcclusion === false ? undefined : smoothingOf(corners),
      light: face.light ?? 0,
      layer: face.layer,
      isFluid,
    }) - 1;
  }

  // shapes gives each face's FACE_TEXELS, in order
  shapes(): Float32Array {
    return new Float32Array(this.numbers);
  }
}

// shadeFromAngle mixes the sides' shades by how much the face points at each
function shadeFromAngle(corners: Corner[]): number {
  const [x, y, z, total] = normalOf(corners);
  if (total === 0) return 1;
  return (x * x * shades.east + y * y * (y > 0 ? shades.up : shades.down) + z * z * shades.south) / total;
}

// upwardOf gives how much a face points up, as the share of its normal that points up
function upwardOf(corners: Corner[]): number {
  const [, y, , total] = normalOf(corners);
  return total === 0 || y <= 0 ? 0 : y * y / total;
}

// areaFromAbove gives how much of a block's square a face covers when it's seen from above, or 0
// if it faces sideways or down. Half the cross product of a quad's diagonals is its area.
function areaFromAbove([a, b, c, d]: Corner[]): number {
  const first = [c![0] - a![0], c![2] - a![2]] as const;
  const second = [d![0] - b![0], d![2] - b![2]] as const;
  return Math.max(0, (first[1] * second[0] - first[0] * second[1]) / 2);
}

// facingOf gives the index in SIDES of the side that a face points exactly the same way as, or
// ASKEW if there isn't one
function facingOf(corners: Corner[]): number {
  const [x, y, z, total] = normalOf(corners);
  const side = SIDE_STEPS.findIndex(([stepX, stepY, stepZ]) => {
    const along = stepX * x + stepY * y + stepZ * z;
    return along > 0 && along * along === total;
  });
  return side < 0 ? ASKEW : side;
}

// smoothingOf works out how to smooth a face's light, if it faces the same way as a side
function smoothingOf(corners: Corner[]): Smoothing | undefined {
  const [x, y, z, total] = normalOf(corners);
  const side = SIDE_STEPS.findIndex(([stepX, stepY, stepZ]) => {
    const along = stepX * x + stepY * y + stepZ * z;
    return along > 0 && along * along > total * 0.999;
  });
  if (side < 0) return undefined;

  const step = SIDE_STEPS[side]!;
  const axis = step.findIndex(value => value !== 0);
  const across = corners[0]![axis]!;
  return {
    side,
    onSide: step[axis]! > 0 ? across > 1 - ON_SIDE : across < ON_SIDE,
    corners: corners.map(corner => corner.map((value, i) => {
      if (i === axis) return 0;
      if (value < ON_SIDE) return -1;
      return value > 1 - ON_SIDE ? 1 : 0;
    }) as [number, number, number]),
  };
}

// normalOf gives which way a face points, as X, Y, and Z, then their squares' total. It isn't
// normalized, so the total is 0 if the face has no area.
function normalOf([a, b, c]: Corner[]): [number, number, number, number] {
  const along = [b![0] - a![0], b![1] - a![1], b![2] - a![2]] as const;
  const across = [c![0] - a![0], c![1] - a![1], c![2] - a![2]] as const;
  const x = along[1] * across[2] - along[2] * across[1];
  const y = along[2] * across[0] - along[0] * across[2];
  const z = along[0] * across[1] - along[1] * across[0];
  return [x, y, z, x * x + y * y + z * z];
}

// FLUID_INSET is how far each of a fluid's faces is inside its side of its block. As in the game,
// it's just enough for the faces of a block that's in the fluid to go in front of them.
export const FLUID_INSET = 0.001;

// The axis that each side faces along
const AXES: Record<Side, number> = { down: 1, up: 1, north: 2, south: 2, west: 0, east: 0 };

// fluidFaces gives the faces of a block of fluid that fills it, in the order of SIDES. Each corner
// of its top is moved to its own height when it's drawn, and the tops of its sides with them. As in
// the game, they don't have ambient occlusion.
export function fluidFaces(still: number, flowing: number): Omit<Face, 'layer'>[] {
  // Flowing textures are twice the size, so only a quarter of one goes on each side
  const upright: Uv[] = [[0, 0], [0, 0.5], [0.5, 0.5], [0.5, 0]];
  const cube = boxCorners(0, 1);
  return SIDES.map(side => {
    const isFlat = side === 'up' || side === 'down';
    // Faces are only moved in from their own side, so they reach the edges of the block, and the
    // faces of fluid next to it, with no gaps between them
    const corners = cube[side].map(corner => corner.map((n, axis) =>
      axis !== AXES[side] ? n : n === 0 ? FLUID_INSET : 1 - FLUID_INSET) as Corner);
    return {
      texture: isFlat ? still : flowing,
      corners,
      uvs: isFlat ? WHOLE_TEXTURE : upright,
      shade: side,
      ambientOcclusion: false,
    };
  });
}

// cubeFaces gives the faces of a cube that fills its block, with the same texture on every side, in
// the order of SIDES
export function cubeFaces(texture: number): Face[] {
  const corners = boxCorners(0, 1);
  return SIDES.map(side =>
    ({ texture, corners: corners[side], uvs: WHOLE_TEXTURE, layer: 'solid', cull: side, shade: side }));
}

const WHOLE_TEXTURE: Uv[] = [[0, 0], [0, 1], [1, 1], [1, 0]];

// Gives the corners of each side of a box from `low` to `high` on every axis, in blocks
function boxCorners(low: number, high: number): Record<Side, Corner[]> {
  return {
    down: [[low, low, high], [low, low, low], [high, low, low], [high, low, high]],
    up: [[low, high, low], [low, high, high], [high, high, high], [high, high, low]],
    north: [[high, high, low], [high, low, low], [low, low, low], [low, high, low]],
    south: [[low, high, high], [low, low, high], [high, low, high], [high, high, high]],
    west: [[low, high, low], [low, low, low], [low, low, high], [low, high, high]],
    east: [[high, high, high], [high, low, high], [high, low, low], [high, high, low]],
  };
}
