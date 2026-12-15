import { type Cell, LAYER_SIZE } from './atlas';
import { type Corner, type Face, SIDES, type Side, type Uv } from './asset-pack';

// FACE_TEXELS is how many sets of 4 numbers each face has in a FaceList's shapes: its first 4 have
// a corner's X, Y, and Z, then its U. The next has the corners' Vs, and the last has where the
// texture starts in the atlas, its size, and its layer.
export const FACE_TEXELS = 6;

// INSIDE is the `cull` of a face that isn't against a side of its block
export const INSIDE = 6;

// The game shades each side by a fixed amount, wherever the sun is
const shades: Record<Side, number> = { down: 0.5, up: 1, north: 0.8, south: 0.8, west: 0.6, east: 0.6 };

// FaceLook is what's needed of a face to pick and colour it, where the rest is in the shapes
export interface FaceLook {
  // cull is the index in SIDES of the side that has to be visible for it to be, or INSIDE
  cull: number;
  // tint is an index in the look's tints, or undefined if it isn't tinted
  tint: number | undefined;
  shade: number;
  // light is the least that it's lit by, from 0 to 15
  light: number;
  translucent: boolean;
}

// FaceList collects every face that blocks are made up of, so each can be drawn by its index
export class FaceList {
  readonly looks: FaceLook[] = [];
  private readonly numbers: number[] = [];

  constructor(private readonly cells: Cell[]) {}

  // add adds a face, and gives its index
  add(face: Face): number {
    const { corners, uvs } = face;
    const cell = this.cells[face.texture]!;
    const u = (corner: number) => (cell.x + uvs[corner]![0] * cell.size) / LAYER_SIZE;
    const v = (corner: number) => (cell.y + uvs[corner]![1] * cell.size) / LAYER_SIZE;
    corners.forEach((corner, i) => this.numbers.push(...corner, u(i)));
    this.numbers.push(v(0), v(1), v(2), v(3));
    this.numbers.push(cell.x / LAYER_SIZE, cell.y / LAYER_SIZE, cell.size / LAYER_SIZE, cell.layer);

    return this.looks.push({
      cull: face.cull ? SIDES.indexOf(face.cull) : INSIDE,
      tint: face.tint,
      shade: face.shade ? shades[face.shade] : shadeFromAngle(corners),
      light: face.light ?? 0,
      translucent: face.layer === 'translucent',
    }) - 1;
  }

  // shapes gives each face's FACE_TEXELS, in order
  shapes(): Float32Array {
    return new Float32Array(this.numbers);
  }
}

// shadeFromAngle mixes the sides' shades by how much the face points at each
function shadeFromAngle([a, b, c]: Corner[]): number {
  const along = [b![0] - a![0], b![1] - a![1], b![2] - a![2]] as const;
  const across = [c![0] - a![0], c![1] - a![1], c![2] - a![2]] as const;
  const x = along[1] * across[2] - along[2] * across[1];
  const y = along[2] * across[0] - along[0] * across[2];
  const z = along[0] * across[1] - along[1] * across[0];
  const total = x * x + y * y + z * z;
  if (total === 0) return 1;
  return (x * x * shades.east + y * y * (y > 0 ? shades.up : shades.down) + z * z * shades.south) / total;
}

// FLUID_INSET is how far a fluid's faces are inside its block. As in the game, it's just enough for
// the faces of a block that's in the fluid to go in front of them.
export const FLUID_INSET = 0.001;

// fluidFaces gives the faces of a block of fluid with its top at `height`, in the order of SIDES
export function fluidFaces(height: number, still: number, flowing: number): Omit<Face, 'layer'>[] {
  // Flowing textures are twice the size, so only a quarter of one goes on each side
  const top = 0.5 - height / 2;
  const upright: Uv[] = [[0, top], [0, 0.5], [0.5, 0.5], [0.5, top]];
  const flat: Uv[] = [[0, 0], [0, 1], [1, 1], [1, 0]];
  const low = FLUID_INSET, high = 1 - FLUID_INSET, surface = height - FLUID_INSET;
  const corners: Record<Side, Corner[]> = {
    down: [[low, low, high], [low, low, low], [high, low, low], [high, low, high]],
    up: [[low, surface, low], [low, surface, high], [high, surface, high], [high, surface, low]],
    north: [[high, surface, low], [high, low, low], [low, low, low], [low, surface, low]],
    south: [[low, surface, high], [low, low, high], [high, low, high], [high, surface, high]],
    west: [[low, surface, low], [low, low, low], [low, low, high], [low, surface, high]],
    east: [[high, surface, high], [high, low, high], [high, low, low], [high, surface, low]],
  };
  return SIDES.map(side => {
    const isFlat = side === 'up' || side === 'down';
    return {
      texture: isFlat ? still : flowing,
      corners: corners[side],
      uvs: isFlat ? flat : upright,
      shade: side,
    };
  });
}
