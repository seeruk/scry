import { type Blocks, type Fluid, SIDES } from './asset-pack';
import { type BiomeTint, parseColour } from './biomes';
import { type FaceList, fluidFaces } from './faces';

// FULL_HEIGHT is how high a fluid is when there's more of it above, in ninths of a block
const FULL_HEIGHT = 9;

// Tint is a colour as 0xRRGGBB, or the name of one that depends on the biome
export type Tint = number | BiomeTint;

// BlockLook is everything that can be drawn for a block's state
export interface BlockLook {
  variants: BlockVariant[];
  totalWeight: number;
  tints: Tint[];
  // fluid is the fluid that the block is, if it's one
  fluid: FluidLook | undefined;
}

// BlockVariant is one of the ways that a block can look, as the indexes of its faces
export interface BlockVariant {
  faces: number[];
  weight: number;
}

// FluidLook is the indexes of a fluid's faces, in the order of SIDES
export interface FluidLook {
  isWater: boolean;
  full: number[];
  // surface is for when its top can be seen, so it's a bit lower
  surface: number[];
}

// BlockLooks finds how blocks look by their state's name, e.g. `minecraft:oak_log[axis=y]`
export class BlockLooks {
  // water is what's drawn around a block that's in water
  readonly water: FluidLook;

  private readonly known = new Map<string, BlockLook>();
  private readonly firstFluidFaces = new Map<string, number>();

  // Adds every face that blocks are made up of to `faces`
  constructor(private readonly blocks: Blocks, readonly faces: FaceList) {
    for (const face of blocks.faces) faces.add(face);
    for (const [block, fluid] of Object.entries(blocks.fluids)) {
      this.firstFluidFaces.set(block, addFluid(fluid, block === 'minecraft:lava' ? 15 : 0, faces));
    }
    this.water = this.fluid('minecraft:water', '')!;
  }

  // find gives a state's look. If the asset pack doesn't have it, there's nothing to draw.
  find(state: string): BlockLook {
    let look = this.known.get(state);
    if (!look) {
      look = this.read(state);
      this.known.set(state, look);
    }
    return look;
  }

  private read(state: string): BlockLook {
    const [block, properties] = splitState(state);
    const fluid = this.fluid(block, properties);
    const index = this.blocks.blocks[block]?.[properties];
    if (index === undefined) return { variants: [], totalWeight: 0, tints: [], fluid };

    const { variants, tints } = this.blocks.looks[index]!;
    return {
      variants: variants.map(({ model, weight }) => ({ faces: this.blocks.models[model]!, weight })),
      totalWeight: variants.reduce((total, variant) => total + variant.weight, 0),
      tints: tints.map(tint => tint.startsWith('#') ? parseColour(tint) : tint as BiomeTint),
      fluid,
    };
  }

  private fluid(block: string, properties: string): FluidLook | undefined {
    const first = this.firstFluidFaces.get(block);
    if (first === undefined) return undefined;
    const atHeight = (height: number) => SIDES.map((_, side) => first + (height - 1) * SIDES.length + side);
    return {
      isWater: block === 'minecraft:water',
      full: atHeight(FULL_HEIGHT),
      surface: atHeight(surfaceHeight(properties)),
    };
  }
}

// splitState splits a state's name into its block's ID, and its properties
function splitState(state: string): [block: string, properties: string] {
  const bracket = state.indexOf('[');
  return bracket === -1 ? [state, ''] : [state.slice(0, bracket), state.slice(bracket + 1, -1)];
}

// A fluid's level is how far it's flowed, from 1 to 7, or 0 for where it comes from. It's falling
// if its level is 8 or more.
function surfaceHeight(properties: string): number {
  const level = Number(/level=(\d+)/.exec(properties)?.[1] ?? 0);
  return level < 8 ? 8 - level : 8;
}

// Adds a fluid's faces for every height it can be, from the lowest, and gives the first one's index
function addFluid(fluid: Fluid, light: number, faces: FaceList): number {
  const first = faces.looks.length;
  for (let height = 1; height <= FULL_HEIGHT; height++) {
    for (const face of fluidFaces(height / FULL_HEIGHT, fluid.still, fluid.flowing)) {
      faces.add({ ...face, layer: fluid.layer, light });
    }
  }
  return first;
}
