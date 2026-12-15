// The parts of an asset pack's JSON that the page uses, as docs/asset-pack.md describes them

export const ASSET_PACK_FORMAT = 1;

// SIDES has a block's sides, in the order of the bits in a chunk's visible sides
export const SIDES = ['down', 'up', 'north', 'south', 'west', 'east'] as const;
export type Side = (typeof SIDES)[number];

export interface PackInfo {
  format: number;
}

export interface Blocks {
  blocks: Record<string, Record<string, number>>;
  looks: Look[];
  models: number[][];
  faces: Face[];
  fluids: Record<string, Fluid>;
  textures: Texture[];
}

export interface Look {
  variants: Variant[];
  tints: string[];
}

export interface Variant {
  model: number;
  weight: number;
}

export type Corner = [x: number, y: number, z: number];
export type Uv = [u: number, v: number];

export interface Face {
  texture: number;
  corners: Corner[];
  uvs: Uv[];
  layer: Layer;
  cull?: Side;
  shade?: Side;
  tint?: number;
  light?: number;
  ambientOcclusion?: boolean;
}

export type Layer = 'solid' | 'cutout' | 'translucent';

export interface Fluid {
  still: number;
  flowing: number;
  layer: Layer;
}

export interface Texture {
  image: string;
  width: number;
  height: number;
  animation?: { frames: { index: number }[] };
}
