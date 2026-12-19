import type { Layer } from '../looks/asset-pack';
import { LAYER_SIZE } from '../looks/atlas';
import { FACE_TEXELS, FLUID_INSET, MOST_FACES } from '../looks/faces';
import { RELIEF_WIDTH } from '../relief/relief';
import { CONTRAST, DARKEST, LIGHTEST, SUN } from '../tile/hillshade';
import { HILLSHADE_STEP, LEVEL_HILLSHADE, LIGHT_BITS, LIGHT_STEPS, LOWEST_Y } from '../tile/mesh';

// SHAPES_WIDTH is how wide the texture of the faces' shapes is. It fits a whole number of faces in
// each row, and every device has textures of at least 2048.
export const SHAPES_WIDTH = Math.floor(2048 / FACE_TEXELS) * FACE_TEXELS;

// FACES_WIDTH is how wide the textures of tiles' faces are, in texels. Every device can have
// textures at least this wide.
export const FACES_WIDTH = 2048;

// GROWTH is how much bigger faces are drawn, from the middle of their block, so they overlap a
// little where they meet. Rounding would otherwise leave cracks at T-junctions that what's behind
// shows through. It must stay well under `FLUID_INSET`, so the faces of blocks in a fluid still go
// in front of the fluid's.
const GROWTH = 1 + 1 / 4096;

// SURFACE_STEPS is how many parts of a block high a picked surface is given in. Its height is a
// whole number of them.
export const SURFACE_STEPS = 256;

// NOTHING_PICKED is what's picked where there's nothing, in place of the surface's height
export const NOTHING_PICKED = -(2 ** 31);

// CUT_OFF is how opaque a pixel of a cut-out's texture has to be to be drawn
const CUT_OFF = 0.4;

// BLOCKED_SHADE is how much darker a corner gets for each block that's in the way of its light
const BLOCKED_SHADE = 0.15;

// AREA_TINT is how much of an area's colour is mixed into what's in it, and AREA_EDGE how much into
// what's along its edge
export const AREA_TINT = 0.3;
export const AREA_EDGE = 0.9;

// AREA_UNIFORMS are the areas that are drawn, and how they're drawn over what's in them
const AREA_UNIFORMS = `
// hasAreas is whether any of what's drawn is in an area
uniform bool hasAreas;
// areas has the area that each cell of what's drawn is in, as its index plus 1, or 0 if it's in
// none, with a cell around it on each side
uniform highp usampler2D areas;
// areaColours has the colour of each area, by its index, in rows of ${FACES_WIDTH}
uniform sampler2D areaColours;
// edgeWidth is how wide an area's edge is, in cells
uniform float edgeWidth;

uint areaIn(ivec2 cell) {
  return texelFetch(areas, cell + 1, 0).r;
}

// Mixes the colour of the area that a point's in, if it's in one, into the colour that's drawn
// there, which is multiplied by its alpha. The point's in a cell, and how far it is across the cell
// from its north-western corner is from 0 to 1 each way. Along the area's edge, i.e. near a cell
// that isn't in it, much more is mixed in.
vec3 withArea(vec3 rgb, float alpha, ivec2 cell, vec2 within) {
  if (!hasAreas) return rgb;
  uint own = areaIn(cell);
  if (own == 0u) return rgb;
  uint index = own - 1u;
  vec3 colour = texelFetch(areaColours, ivec2(index % ${FACES_WIDTH}u, index / ${FACES_WIDTH}u), 0).rgb;
  // Only the cells next to it are known, so an edge is at most a cell wide
  float width = min(edgeWidth, 1.0);
  bvec2 nearStart = lessThan(within, vec2(width)), nearEnd = greaterThan(within, vec2(1.0 - width));
  bool west = nearStart.x && areaIn(cell + ivec2(-1, 0)) != own;
  bool east = nearEnd.x && areaIn(cell + ivec2(1, 0)) != own;
  bool north = nearStart.y && areaIn(cell + ivec2(0, -1)) != own;
  bool south = nearEnd.y && areaIn(cell + ivec2(0, 1)) != own;
  // An inside corner's only on the cell diagonally out of it
  bool corner = nearStart.x && nearStart.y && areaIn(cell + ivec2(-1, -1)) != own
    || nearEnd.x && nearStart.y && areaIn(cell + ivec2(1, -1)) != own
    || nearStart.x && nearEnd.y && areaIn(cell + ivec2(-1, 1)) != own
    || nearEnd.x && nearEnd.y && areaIn(cell + ivec2(1, 1)) != own;
  bool edge = west || east || north || south || corner;
  return mix(rgb, colour * alpha, edge ? ${glslFloat(AREA_EDGE)} : ${glslFloat(AREA_TINT)});
}`;

// LIGHT_UNIFORMS is how a map's lit at the moment, and how bright that makes what's drawn
const LIGHT_UNIFORMS = `
// The colours of daylight and of light from blocks, each made darker by how weak it is
uniform vec3 daylight;
uniform vec3 blockLight;

// How bright something is, from the light from blocks and daylight on it, from 0 to 15 each
vec3 brightness(float fromBlocks, float fromSky) {
  vec3 light = max(fromBlocks / 15.0 * blockLight, fromSky / 15.0 * daylight);
  return 0.12 + 0.88 * pow(light, vec3(1.4));
}

// How much a hillshade lightens or darkens something with light from blocks on it, from 0 to 15.
// It's less the more light there is, so what glows, and what it lights, isn't shaded by the sun.
float hillshaded(float hillshade, float fromBlocks) {
  return mix(hillshade, 1.0, fromBlocks / 15.0);
}`;

// VERTEX_SHADER places a corner of a face of a Mesh, which is drawn as 2 triangles. Each face has
// 4 vertices, one for each corner, in order.
export const VERTEX_SHADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

uniform sampler2D shapes;
// faces has the FACE_WORDS of the faces in one layer of a tile, a texel each
uniform usampler2D faces;
// orders has the other orders that the faces can be drawn in, as a Mesh's orders has them, a
// texel for each face, and order is which to draw them in, or 0 for the order they're in
uniform usampler2D orders;
uniform int order;
// tints has the colours that the tile's faces are multiplied by, in a row
uniform sampler2D tints;
uniform mat4 matrix;
// tipped is how far the camera's tipped over towards looking straight down, from 0 to 1. As it
// goes up, faces are hillshaded more and their corners darkened less, until they're shaded as
// reliefs are.
uniform float tipped;
// sky is how much daylight comes from a sky, from 0 to 1, so it's less under what's above
uniform float sky;
uniform vec3 offset;
${LIGHT_UNIFORMS}

out vec2 uv;
flat out vec4 cell;
out vec3 colour;
flat out float depth;
// place is the first of the face's words, which has where its block is in the tile
flat out uint place;
// worldY is how high the face is in the world
out float worldY;

// The face's words
uvec4 face;

vec4 shape(int part) {
  int at = int(face.y & ${MOST_FACES - 1}u) * ${FACE_TEXELS} + part;
  return texelFetch(shapes, ivec2(at % ${SHAPES_WIDTH}, at / ${SHAPES_WIDTH}), 0);
}

// The height of a corner of a fluid's top, as a fraction of a block, from the face's words
float fluidHeight(uint at) {
  uint heights = at < 3u ? face.z >> (at * 8u) : face.w;
  return float(heights & 255u) / 255.0;
}

// Each face is 2 triangles, split between its first and third corners
const int CORNERS[6] = int[6](0, 1, 2, 0, 2, 3);

void main() {
  int index = gl_VertexID / 6;
  if (order > 0) index = int(texelFetch(orders, ivec2(index % ${FACES_WIDTH}, index / ${FACES_WIDTH}), 0)[order - 1]);
  face = texelFetch(faces, ivec2(index % ${FACES_WIDTH}, index / ${FACES_WIDTH}), 0);
  int corner = CORNERS[gl_VertexID % 6];
  vec4 position = shape(corner);
  uv = vec2(position.w, shape(4)[corner]);
  cell = shape(5);
  vec4 look = shape(6);
  bool isFluid = look.y > 0.5;

  // A fluid's top is as high as the face says at each corner, along with the tops of its sides.
  // Their textures are cut off there, rather than squashed.
  if (isFluid && position.y > 0.5) {
    float height = fluidHeight((position.z > 0.5 ? 2u : 0u) + (position.x > 0.5 ? 1u : 0u));
    position.y = height - ${FLUID_INSET};
    // A side goes down from its first corner to its second
    bool isSide = shape(1).y < 0.5;
    if (isSide) uv.y = cell.y + (0.5 - height / 2.0) * cell.z;
  }

  vec3 block = vec3(face.x & 127u, float(face.x >> 14 & 4095u) + ${LOWEST_Y}.0, face.x >> 7 & 127u);
  vec3 grown = 0.5 + (position.xyz - 0.5) * ${GROWTH};
  gl_Position = matrix * vec4(block + grown + offset, 1.0);
  depth = float(face.y >> 26);
  place = face.x;
  worldY = block.y + grown.y;

  int tintIndex = int(face.z >> 28 | face.w >> 28 << 4);
  vec3 tint = texelFetch(tints, ivec2(tintIndex, 0), 0).rgb;
  float blocked = float(face.y >> (18u + uint(corner) * 2u) & 3u);
  float hillshade = 1.0 + (float(face.x >> 26) - ${glslFloat(LEVEL_HILLSHADE)}) * ${glslFloat(HILLSHADE_STEP)};
  // A fluid's face has the same light at every corner, after the last corner's height
  uvec2 cornerLight = isFluid
    ? uvec2(face.w >> 8u, face.w >> ${8 + LIGHT_BITS}u) & ${2 ** LIGHT_BITS - 1}u
    : uvec2(face.z, face.w) >> (uint(corner) * ${LIGHT_BITS}u) & ${2 ** LIGHT_BITS - 1}u;
  float fromBlocks = float(cornerLight.y) / ${LIGHT_STEPS}.0;
  float fromSky = mix(15.0, float(cornerLight.x) / ${LIGHT_STEPS}.0, sky);
  float shade = look.x * (1.0 - blocked * ${glslFloat(BLOCKED_SHADE)} * (1.0 - tipped))
    * hillshaded(mix(1.0, hillshade, tipped), fromBlocks);
  colour = tint * brightness(fromBlocks, fromSky) * shade;
}`;

// fragmentShader colours a face in a layer from the atlas, and fades whatever's deep in water. Both
// the atlas and what it gives have their colours multiplied by their alpha. As the camera tips
// over, textures fade into their average colour, which is what reliefs have. Only a cut-out's
// shader discards pixels, as the graphics chip can't skip hidden pixels for one that might.
export function fragmentShader(layer: Layer): string {
  return `#version 300 es
precision highp float;
precision highp sampler2DArray;

uniform sampler2DArray atlas;
// tipped is how far the camera's tipped over towards looking straight down, from 0 to 1
uniform float tipped;
// smoothEdges blends the edges of textures' see-through parts by how much of each pixel they cover
uniform bool smoothEdges;

in vec2 uv;
flat in vec4 cell;
in vec3 colour;
flat in float depth;

out vec4 result;

const vec3 deepWater = vec3(0.08, 0.22, 0.45);
const float halfPixel = 0.5 / ${LAYER_SIZE}.0;

// How much of the pixel a cut-out covers, which is 0 or 1 unless its edges are smoothed
float coverage(float alpha) {
  // The edge is sharpened to a pixel wide, however small the texture's drawn
  if (smoothEdges) return clamp((alpha - ${glslFloat(CUT_OFF)}) / max(fwidth(alpha), 0.0001) + 0.5, 0.0, 1.0);
  return alpha < ${glslFloat(CUT_OFF)} ? 0.0 : 1.0;
}

void main() {
  // At its very edge, it'd otherwise be the next texture's pixel
  vec2 at = clamp(uv, cell.xy + halfPixel, cell.xy + cell.z - halfPixel);
  vec4 texel = texture(atlas, vec3(at, cell.w));
  // Each texture fills a cell whose size is a power of 2, so its average is the one pixel the cell
  // shrinks to in the atlas's mipmaps
  vec4 average = textureLod(atlas, vec3(cell.xy + cell.z / 2.0, cell.w), log2(cell.z * ${LAYER_SIZE}.0));
${MAIN_ENDS[layer]}
}`;
}

// MAIN_ENDS finishes each layer's fragment shader. A solid face's texture has nothing to see
// through, so it's drawn as if its alpha is 1, as it is in the game.
const MAIN_ENDS: Record<Layer, string> = {
  solid: `
  vec3 rgb = mix(texel.rgb, average.rgb, tipped) * colour;
  result = vec4(mix(rgb, deepWater, 1.0 - exp(-depth / 11.0)), 1.0);`,
  cutout: `
  float alpha = coverage(texel.a);
  // Pixels with nothing in them can't be coloured, as their colour's divided by their alpha
  if (alpha <= 0.0 || texel.a <= 0.0) discard;
  vec3 rgb = mix(texel.rgb / texel.a, average.rgb / max(average.a, 0.0001), tipped) * colour;
  result = vec4(mix(rgb, deepWater, 1.0 - exp(-depth / 11.0)), alpha);`,
  translucent: `
  result = mix(texel, average, tipped) * vec4(colour, 1.0);`,
};

// pickFragmentShader gives the block that a face in a layer is on, and how high the face is, where
// the face can be seen. A cut-out's holes are left out as they're drawn, and so are the clear parts
// of a translucent face.
export function pickFragmentShader(layer: Layer): string {
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;

uniform sampler2DArray atlas;
// corner is where the tile's north-west corner is, in blocks
uniform ivec2 corner;

in vec2 uv;
flat in vec4 cell;
flat in uint place;
in float worldY;

out ivec4 picked;

const float halfPixel = 0.5 / ${LAYER_SIZE}.0;

void main() {
  vec2 at = clamp(uv, cell.xy + halfPixel, cell.xy + cell.z - halfPixel);
  float alpha = texture(atlas, vec3(at, cell.w)).a;
${PICK_DISCARDS[layer]}
  picked = ivec4(
    corner.x + int(place & 127u),
    int(place >> 14 & 4095u) + ${LOWEST_Y},
    corner.y + int(place >> 7 & 127u),
    int(round(worldY * ${SURFACE_STEPS}.0)));
}`;
}

// PICK_DISCARDS leaves out the parts of each layer's faces that can't be seen
const PICK_DISCARDS: Record<Layer, string> = {
  solid: '',
  cutout: `  if (alpha < ${glslFloat(CUT_OFF)}) discard;`,
  translucent: '  if (alpha <= 0.0) discard;',
};

// RELIEF_VERTEX_SHADER places a part of a relief, which is drawn flat as 2 triangles
export const RELIEF_VERTEX_SHADER = `#version 300 es
precision highp float;

uniform mat4 matrix;
uniform vec3 offset;
uniform float width;
// pixels is where the part that's drawn starts in the relief, and how wide it is, in its pixels
uniform vec3 pixels;

out vec2 at;

const vec2 corners[6] = vec2[](vec2(0, 0), vec2(0, 1), vec2(1, 1), vec2(0, 0), vec2(1, 1), vec2(1, 0));

void main() {
  vec2 corner = corners[gl_VertexID];
  at = pixels.xy + corner * pixels.z;
  gl_Position = matrix * vec4(offset + vec3(corner.x, 0.0, corner.y) * width, 1.0);
}`;

// RELIEF_FRAGMENT_SHADER colours a relief's pixel, hillshades it by how its heights slope, and
// draws the areas it's in
export const RELIEF_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;

uniform sampler2D colours;
uniform isampler2D heights;
uniform sampler2D light;
uniform float pixelWidth;
${LIGHT_UNIFORMS}
${AREA_UNIFORMS}

in vec2 at;

out vec4 result;

const vec3 sun = vec3(${SUN.map(glslFloat).join(', ')});

// The height of a pixel next to this one, or this one's own if there's nothing there
float heightNear(ivec2 pixel, float own) {
  if (texelFetch(colours, pixel, 0).a < 0.5) return own;
  return float(texelFetch(heights, pixel, 0).r);
}

void main() {
  ivec2 pixel = clamp(ivec2(at), ivec2(0), ivec2(${RELIEF_WIDTH - 1}));
  vec4 colour = texelFetch(colours, pixel, 0);
  if (colour.a < 0.5) discard;

  // At an edge, the slope is only from the pixel on the other side
  float own = float(texelFetch(heights, pixel, 0).r);
  ivec2 west = max(pixel - ivec2(1, 0), 0), east = min(pixel + ivec2(1, 0), ${RELIEF_WIDTH - 1});
  ivec2 north = max(pixel - ivec2(0, 1), 0), south = min(pixel + ivec2(0, 1), ${RELIEF_WIDTH - 1});
  float eastward = (heightNear(east, own) - heightNear(west, own)) / (float(east.x - west.x) * pixelWidth);
  float southward = (heightNear(south, own) - heightNear(north, own)) / (float(south.y - north.y) * pixelWidth);

  // Level ground keeps its colour, and slopes are lighter or darker by how much they face the sun
  vec3 normal = normalize(vec3(-eastward, 1.0, -southward));
  float lit = dot(normal, sun) / sun.y;
  // A relief's pixels are all under the sky, so they're in full daylight, whatever its strength
  float blockLight = texelFetch(light, pixel, 0).r * 255.0;
  float hillshade = clamp(1.0 + (lit - 1.0) * ${glslFloat(CONTRAST)}, ${glslFloat(DARKEST)}, ${glslFloat(LIGHTEST)});
  vec3 rgb = colour.rgb * brightness(blockLight, 15.0) * hillshaded(hillshade, blockLight);
  result = vec4(withArea(rgb, 1.0, pixel, clamp(at - vec2(pixel), 0.0, 1.0)), 1.0);
}`;

// AREA_VERTEX_SHADER places a corner of an area's box, moving those on its edges by the edges'
// width
export const AREA_VERTEX_SHADER = `#version 300 es
precision highp float;

uniform mat4 matrix;
// offset is how far the corner that the boxes' corners are measured from is from the camera
uniform vec3 offset;
// edgeWidth is how wide the boxes' edges are, in blocks
uniform float edgeWidth;

in vec3 corner;
// grow is which way, and how many edges' widths, the corner's moved
in vec3 grow;
// colour is the colour there, and how much of what's behind it it covers
in vec4 colour;

out vec4 shade;

void main() {
  vec3 at = corner + grow * edgeWidth;
  gl_Position = matrix * vec4(at + offset, 1.0);
  shade = colour;
}`;

// AREA_FRAGMENT_SHADER colours an area's box, with its colour multiplied by its alpha
export const AREA_FRAGMENT_SHADER = `#version 300 es
precision mediump float;

in vec4 shade;

out vec4 result;

void main() {
  result = vec4(shade.rgb * shade.a, shade.a);
}`;

// glslFloat writes a number so that GLSL reads it as a float, even if it's whole
function glslFloat(value: number): string {
  return Number.isInteger(value) ? `${value}.0` : String(value);
}
