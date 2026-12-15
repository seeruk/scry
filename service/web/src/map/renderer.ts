import { LAYER_SIZE, SMALLEST_CELL } from '../looks/atlas';
import type { DrawnLooks } from '../looks/looks';
import { FACE_WORDS, type Mesh, type TilePos } from '../tile/mesh';
import type { Camera } from './camera';
import { FRAGMENT_SHADER, SHAPES_WIDTH, VERTEX_SHADER } from './shaders';

// Drawing at more than this many pixels for each CSS pixel is a lot slower, and looks much the same
const MAX_PIXEL_RATIO = 2;

// What's behind the map, where nothing's been explored
const BACKGROUND = [0.56, 0.66, 0.75] as const;

// DrawnTile is a tile that's ready on the graphics chip
export interface DrawnTile {
  pos: TilePos;
  bottom: number;
  top: number;
  bytes: number;
  solid: Faces;
  translucent: Faces;
}

interface Faces {
  buffer: WebGLBuffer;
  count: number;
}

// Renderer draws tiles on a canvas, with WebGL
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly uniforms: Record<'matrix' | 'offset' | 'translucent', WebGLUniformLocation | null>;

  // Throws if the browser can't use WebGL 2
  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      // Screens with more pixels don't need it, and it's slower
      antialias: devicePixelRatio < MAX_PIXEL_RATIO,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('this browser, or its graphics chip, can\'t use WebGL 2');
    this.gl = gl;

    const program = link(gl);
    gl.useProgram(program);
    this.uniforms = {
      matrix: gl.getUniformLocation(program, 'matrix'),
      offset: gl.getUniformLocation(program, 'offset'),
      translucent: gl.getUniformLocation(program, 'translucent'),
    };
    gl.uniform1i(gl.getUniformLocation(program, 'shapes'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'atlas'), 1);

    gl.enableVertexAttribArray(0);
    gl.vertexAttribDivisor(0, 1);
    gl.clearColor(...BACKGROUND, 1);
    gl.enable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    // Some of a model's faces are in the same place, where the later one goes on top
    gl.depthFunc(gl.LEQUAL);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  // resize matches the canvas's pixels to its size on the page, in CSS pixels
  resize(width: number, height: number) {
    const ratio = Math.min(MAX_PIXEL_RATIO, devicePixelRatio);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  // setLooks gives the graphics chip everything that tiles are drawn with
  setLooks({ atlas, shapes }: DrawnLooks) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    const rows = Math.ceil(shapes.length / 4 / SHAPES_WIDTH);
    const padded = new Float32Array(rows * SHAPES_WIDTH * 4);
    padded.set(shapes);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, SHAPES_WIDTH, rows);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SHAPES_WIDTH, rows, gl.RGBA, gl.FLOAT, padded);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
    const layers = atlas.length / 4 / LAYER_SIZE ** 2;
    // Down to where the smallest cells are a single pixel
    const sizes = Math.log2(SMALLEST_CELL) + 1;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, sizes, gl.RGBA8, LAYER_SIZE, LAYER_SIZE, layers);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, LAYER_SIZE, LAYER_SIZE, layers,
      gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  // add gives the graphics chip a tile, until it's removed
  add(pos: TilePos, { solid, translucent, bottom, top }: Mesh): DrawnTile {
    return {
      pos, bottom, top,
      bytes: solid.byteLength + translucent.byteLength,
      solid: this.upload(solid),
      translucent: this.upload(translucent),
    };
  }

  remove(tile: DrawnTile) {
    this.gl.deleteBuffer(tile.solid.buffer);
    this.gl.deleteBuffer(tile.translucent.buffer);
  }

  draw(camera: Camera, tiles: DrawnTile[]) {
    const { gl } = this;
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(this.uniforms.matrix, false, camera.matrix(tiles));

    gl.disable(gl.BLEND);
    gl.uniform1i(this.uniforms.translucent, 0);
    for (const tile of tiles) this.drawFaces(camera, tile, tile.solid);

    // These are drawn over what's behind them, without hiding each other
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.uniform1i(this.uniforms.translucent, 1);
    for (const tile of tiles) this.drawFaces(camera, tile, tile.translucent);
  }

  private upload(words: Uint32Array): Faces {
    const { gl } = this;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, words, gl.STATIC_DRAW);
    return { buffer, count: words.length / FACE_WORDS };
  }

  private drawFaces(camera: Camera, tile: DrawnTile, { buffer, count }: Faces) {
    if (count === 0) return;
    const { gl } = this;
    gl.uniform3f(this.uniforms.offset, ...camera.offset(tile.pos));
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribIPointer(0, FACE_WORDS, gl.UNSIGNED_INT, 0, 0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
  }
}

function link(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`the shaders don't link: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`a shader doesn't compile: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}
