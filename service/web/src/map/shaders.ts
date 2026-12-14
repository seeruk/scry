import { LAYER_SIZE } from '../looks/atlas';
import { FACE_TEXELS } from '../looks/faces';
import { LOWEST_Y } from '../tile/mesh';

// SHAPES_WIDTH is how wide the texture of the faces' shapes is. It fits a whole number of faces in
// each row, and every device has textures of at least 2048.
export const SHAPES_WIDTH = Math.floor(2048 / FACE_TEXELS) * FACE_TEXELS;

// VERTEX_SHADER places a face of a Mesh, which is drawn as 2 triangles
export const VERTEX_SHADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) in uvec3 face;

uniform sampler2D shapes;
uniform mat4 matrix;
uniform vec3 offset;

out vec2 uv;
flat out vec4 cell;
flat out vec3 colour;
flat out float depth;

const int corners[6] = int[6](0, 1, 2, 0, 2, 3);

vec4 shape(int part) {
  int at = int(face.y & 0xFFFFFu) * ${FACE_TEXELS} + part;
  return texelFetch(shapes, ivec2(at % ${SHAPES_WIDTH}, at / ${SHAPES_WIDTH}), 0);
}

void main() {
  int corner = corners[gl_VertexID];
  vec4 position = shape(corner);
  vec3 block = vec3(face.x & 127u, float(face.x >> 14) + ${LOWEST_Y}.0, face.x >> 7 & 127u);
  gl_Position = matrix * vec4(block + position.xyz + offset, 1.0);

  uv = vec2(position.w, shape(4)[corner]);
  cell = shape(5);
  depth = float(face.z >> 24);

  float light = float(max(face.y >> 20 & 15u, face.y >> 24 & 15u)) / 15.0;
  vec3 tint = vec3(face.z >> 16 & 255u, face.z >> 8 & 255u, face.z & 255u) / 255.0;
  colour = tint * (0.12 + 0.88 * pow(light, 1.4));
}`;

// FRAGMENT_SHADER colours a face from the atlas, and fades whatever's deep in water. Both the atlas
// and what it gives have their colours multiplied by their alpha.
export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2DArray;

uniform sampler2DArray atlas;
uniform bool translucent;

in vec2 uv;
flat in vec4 cell;
flat in vec3 colour;
flat in float depth;

out vec4 result;

const vec3 deepWater = vec3(0.08, 0.22, 0.45);
const float halfPixel = 0.5 / ${LAYER_SIZE}.0;

void main() {
  // At its very edge, it'd otherwise be the next texture's pixel
  vec2 at = clamp(uv, cell.xy + halfPixel, cell.xy + cell.z - halfPixel);
  vec4 texel = texture(atlas, vec3(at, cell.w));
  if (translucent) {
    result = vec4(texel.rgb * colour, texel.a);
    return;
  }
  if (texel.a < 0.4) discard;
  result = vec4(mix(texel.rgb / texel.a * colour, deepWater, 1.0 - exp(-depth / 11.0)), 1.0);
}`;
