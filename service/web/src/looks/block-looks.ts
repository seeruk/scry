import { type Blocks, type Fluid, SIDES } from './asset-pack';
import { type BiomeTint, parseColour } from './biomes';
import { cubeFaces, type FaceList, type FaceLook, fluidFaces } from './faces';

// Tint is a colour as 0xRRGGBB, or the name of one that depends on the biome
export type Tint = number | BiomeTint;

// DARKNESS is the state that connectors send for a hidden space that faces one that can be seen
// into, e.g. behind tinted glass, which is drawn black
export const DARKNESS = 'minecraft:void_air';
const BLACK = 0x000000;

// BlockLook is everything that can be drawn for a block's state
export interface BlockLook {
  variants: BlockVariant[];
  totalWeight: number;
  tints: Tint[];
  // fluid is the fluid that the block is, if it's one
  fluid: FluidLook | undefined;
  // isMissing is whether the asset pack doesn't have the state, and it isn't a fluid
  isMissing: boolean;
  // isFullBlock is whether it has a face on every side that hides what's next to it, as a full
  // block does. It's taken from its first variant.
  isFullBlock: boolean;
  // top is how high its top is, as a relief's height is worked out: FLUID_TOP if it has a fluid or
  // water, or the top of its faces that face up, if they cover at least half of its square from
  // above. It's undefined if they don't. Faces are taken from its first variant, with textures that
  // can be seen through taken as solid.
  top: number | undefined;
  // hasWater is whether the block is water, or has water in it, e.g. if it's waterlogged
  hasWater: boolean;
}

// BlockVariant is one of the ways that a block can look, as the indexes of its faces
export interface BlockVariant {
  faces: number[];
  weight: number;
}

// FluidLook is the indexes of a fluid's faces, in the order of SIDES, and how high it is
export interface FluidLook {
  isWater: boolean;
  faces: number[];
  // surface is how high its top is, as a fraction of a block, unless there's more of it above
  surface: number;
}

// BlockLooks finds how blocks look by their state's name, e.g. `minecraft:oak_log[axis=y]`
export class BlockLooks {
  // water is what's drawn around a block that's in water
  readonly water: FluidLook;
  // missing is a cube with the texture after the asset pack's on every side, which can be drawn for
  // blocks that the asset pack doesn't have
  readonly missing: BlockVariant;
  private readonly darkness: BlockLook;

  // blocks has the parts of the asset pack's blocks that states' looks are read from. It leaves out
  // the rest, as the faces take up a lot of memory, and `faces` has them already.
  private readonly blocks: Pick<Blocks, 'blocks' | 'looks' | 'models'>;
  private readonly known = new Map<string, BlockLook>();
  private readonly firstFluidFaces = new Map<string, number>();

  // Adds every face that blocks are made up of to `faces`
  constructor(blocks: Blocks, readonly faces: FaceList) {
    this.blocks = { blocks: blocks.blocks, looks: blocks.looks, models: blocks.models };
    for (const face of blocks.faces) faces.add(face);
    for (const [block, fluid] of Object.entries(blocks.fluids)) {
      this.firstFluidFaces.set(block, addFluid(fluid, block === 'minecraft:lava' ? 15 : 0, faces));
    }
    this.water = this.fluid('minecraft:water', '')!;
    this.missing = { faces: cubeFaces(blocks.textures.length).map(face => faces.add(face)), weight: 1 };
    this.darkness = darknessLook(blocks.textures.length, faces);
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
    if (state === DARKNESS) return this.darkness;
    const [block, properties] = splitState(state);
    const fluid = this.fluid(block, properties);
    const hasWater = block === 'minecraft:water' || WATER_IN_BLOCKS.has(block)
      || /\bwaterlogged=true\b/.test(properties);
    const index = this.blocks.blocks[block]?.[properties];
    const fluidTop = fluid || hasWater ? FLUID_TOP : undefined;
    if (index === undefined) {
      return {
        variants: [], totalWeight: 0, tints: [], fluid, isMissing: !fluid, isFullBlock: false, top: fluidTop, hasWater,
      };
    }

    const { variants, tints } = this.blocks.looks[index]!;
    const firstFaces = this.blocks.models[variants[0]?.model ?? -1]?.map(face => this.faces.looks[face]!) ?? [];
    return {
      variants: variants.map(({ model, weight }) => ({ faces: this.blocks.models[model]!, weight })),
      totalWeight: variants.reduce((total, variant) => total + variant.weight, 0),
      tints: tints.map(tint => tint.startsWith('#') ? parseColour(tint) : tint as BiomeTint),
      fluid,
      isMissing: false,
      isFullBlock: SIDES.every((_, side) => firstFaces.some(face => face.cull === side)),
      top: fluidTop ?? topOf(firstFaces),
      hasWater,
    };
  }

  private fluid(block: string, properties: string): FluidLook | undefined {
    const first = this.firstFluidFaces.get(block);
    if (first === undefined) return undefined;
    return {
      isWater: block === 'minecraft:water',
      faces: SIDES.map((_, side) => first + side),
      surface: surfaceHeight(properties),
    };
  }
}

// FLUID_TOP is how high the top of a fluid that hasn't flowed is, when there's none above it. Any
// fluid's top counts as this however far it's flowed, so lakes are level, nearly as in the game.
const FLUID_TOP = 8 / 9;

// RELIEF_COVER is how much of its square a block must cover from above to give a relief its height
const RELIEF_COVER = 0.5;

// topOf gives the top of a model's faces that face up, if they cover enough of its square
function topOf(faces: FaceLook[]): number | undefined {
  const upward = faces.filter(face => face.fromAbove > 0);
  if (upward.reduce((total, face) => total + face.fromAbove, 0) < RELIEF_COVER) return undefined;
  return Math.max(...upward.map(face => face.top));
}

// darknessLook gives darkness's look: a cube with the texture after the asset pack's, tinted black
function darknessLook(texture: number, faces: FaceList): BlockLook {
  const cube = cubeFaces(texture).map(face => faces.add({ ...face, tint: 0 }));
  return {
    variants: [{ faces: cube, weight: 1 }],
    totalWeight: 1,
    tints: [BLACK],
    fluid: undefined,
    isMissing: false,
    isFullBlock: true,
    top: 1,
    hasWater: false,
  };
}

// WATER_IN_BLOCKS are the blocks that always have water in them, without a property that says so
const WATER_IN_BLOCKS = new Set([
  'minecraft:kelp', 'minecraft:kelp_plant', 'minecraft:seagrass', 'minecraft:tall_seagrass', 'minecraft:bubble_column',
]);

// splitState splits a state's name into its block's ID, and its properties
function splitState(state: string): [block: string, properties: string] {
  const bracket = state.indexOf('[');
  return bracket === -1 ? [state, ''] : [state.slice(0, bracket), state.slice(bracket + 1, -1)];
}

// A fluid's level is how far it's flowed, from 1 to 7, or 0 for where it comes from. It's falling
// if its level is 8 or more. As in the game, its top is 8 ninths of a block high at level 0, and a
// ninth lower for each level after that.
function surfaceHeight(properties: string): number {
  const level = Number(/level=(\d+)/.exec(properties)?.[1] ?? 0);
  return (level < 8 ? 8 - level : 8) / 9;
}

// Adds a fluid's faces, and gives the first one's index
function addFluid(fluid: Fluid, light: number, faces: FaceList): number {
  const first = faces.looks.length;
  for (const face of fluidFaces(fluid.still, fluid.flowing)) faces.add({ ...face, layer: fluid.layer, light }, true);
  return first;
}
