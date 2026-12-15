import { LAYER_SIZE, SMALLEST_CELL } from '../looks/atlas';
import type { DrawnLooks } from '../looks/looks';
import { type Relief, RELIEF_WIDTH, type ReliefPos } from '../relief/relief';
import { FACE_WORDS, type Mesh, type TilePos } from '../tile/mesh';
import type { Camera } from './camera';
import type { Colour, Light } from './lighting';
import type { Settings } from './settings';
import {
  FRAGMENT_SHADER, RELIEF_FRAGMENT_SHADER, RELIEF_VERTEX_SHADER, SHAPES_WIDTH, VERTEX_SHADER,
} from './shaders';

// Drawing at more than this many pixels for each CSS pixel is a lot slower, and looks much the same
const MAX_PIXEL_RATIO = 2;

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

// DrawnRelief is a relief that's ready on the graphics chip
export interface DrawnRelief {
  pos: ReliefPos;
  bytes: number;
  colours: WebGLTexture;
  heights: WebGLTexture;
  light: WebGLTexture;
}

// ReliefPart is the part of a relief that's over a square at its level or below, which is drawn in
// place of a relief that's still loading
export interface ReliefPart {
  relief: DrawnRelief;
  part: ReliefPos;
}

// Renderer draws tiles and reliefs on a canvas, with WebGL
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly blocks: WebGLProgram;
  private readonly uniforms:
    Record<'matrix' | 'offset' | 'tipped' | 'translucent' | 'smoothEdges', WebGLUniformLocation | null>;
  private readonly reliefs: WebGLProgram;
  private readonly reliefUniforms: Record<'matrix' | 'offset' | 'width' | 'pixels' | 'pixelWidth', WebGLUniformLocation | null>;
  private background: Colour = [0, 0, 0];
  private light: Light = { daylight: [1, 1, 1], blockLight: [1, 1, 1], sky: 0 };
  private resolution: Settings['resolution'];
  private smoothEdges: boolean;
  // size is the canvas's size on the page, in CSS pixels
  private size = { width: 1, height: 1 };

  // Throws if the browser can't use WebGL 2. Anti-aliasing can't be changed once it's made.
  constructor(
    private readonly canvas: HTMLCanvasElement,
    { antialiasing, resolution, smoothEdges }: Pick<Settings, 'antialiasing' | 'resolution' | 'smoothEdges'>,
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: antialiasing, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('this browser, or its graphics chip, can\'t use WebGL 2');
    this.gl = gl;

    this.reliefs = link(gl, RELIEF_VERTEX_SHADER, RELIEF_FRAGMENT_SHADER);
    gl.useProgram(this.reliefs);
    this.reliefUniforms = {
      matrix: gl.getUniformLocation(this.reliefs, 'matrix'),
      offset: gl.getUniformLocation(this.reliefs, 'offset'),
      width: gl.getUniformLocation(this.reliefs, 'width'),
      pixels: gl.getUniformLocation(this.reliefs, 'pixels'),
      pixelWidth: gl.getUniformLocation(this.reliefs, 'pixelWidth'),
    };
    gl.uniform1i(gl.getUniformLocation(this.reliefs, 'colours'), 2);
    gl.uniform1i(gl.getUniformLocation(this.reliefs, 'heights'), 3);
    gl.uniform1i(gl.getUniformLocation(this.reliefs, 'light'), 4);

    this.blocks = link(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    gl.useProgram(this.blocks);
    this.uniforms = {
      matrix: gl.getUniformLocation(this.blocks, 'matrix'),
      offset: gl.getUniformLocation(this.blocks, 'offset'),
      tipped: gl.getUniformLocation(this.blocks, 'tipped'),
      translucent: gl.getUniformLocation(this.blocks, 'translucent'),
      smoothEdges: gl.getUniformLocation(this.blocks, 'smoothEdges'),
    };
    gl.uniform1i(gl.getUniformLocation(this.blocks, 'shapes'), 0);
    gl.uniform1i(gl.getUniformLocation(this.blocks, 'atlas'), 1);

    gl.vertexAttribDivisor(0, 1);
    gl.vertexAttribDivisor(1, 1);
    gl.enable(gl.CULL_FACE);
    // Some of a model's faces are in the same place, where the later one goes on top
    gl.depthFunc(gl.LEQUAL);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.useLight();
    this.resolution = resolution;
    this.smoothEdges = smoothEdges && antialiasing;
  }

  // resize matches the canvas's pixels to its size on the page, in CSS pixels
  resize(width: number, height: number) {
    this.size = { width, height };
    const ratio = Math.min(MAX_PIXEL_RATIO, devicePixelRatio) * (this.resolution === 'half' ? 0.5 : 1);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  // setResolution draws at another resolution, from the next frame
  setResolution(resolution: Settings['resolution']) {
    this.resolution = resolution;
    this.resize(this.size.width, this.size.height);
  }

  // setSmoothEdges sets whether the edges of see-through parts of textures are blended, which they
  // only can be with anti-aliasing
  setSmoothEdges(smoothEdges: boolean) {
    this.smoothEdges = smoothEdges && this.gl.getContextAttributes()?.antialias === true;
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

  // setBackground sets the colour behind the map, where nothing's been explored, as it is in full
  // daylight
  setBackground(colour: Colour) {
    this.background = colour;
    this.useLight();
  }

  // setLight sets how everything's lit, including the background
  setLight(light: Light) {
    this.light = light;
    this.useLight();
  }

  // clear draws only the background
  clear() {
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  // addRelief gives the graphics chip a relief, until it's removed
  addRelief(pos: ReliefPos, { colours, heights, light }: Relief): DrawnRelief {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE2);
    return {
      pos,
      bytes: colours.byteLength + heights.byteLength + light.byteLength,
      colours: this.uploadPixels(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, colours),
      heights: this.uploadPixels(gl.R16I, gl.RED_INTEGER, gl.SHORT, heights),
      light: this.uploadPixels(gl.R8, gl.RED, gl.UNSIGNED_BYTE, light),
    };
  }

  removeRelief(relief: DrawnRelief) {
    this.gl.deleteTexture(relief.colours);
    this.gl.deleteTexture(relief.heights);
    this.gl.deleteTexture(relief.light);
  }

  // drawReliefs draws parts of reliefs from straight above
  drawReliefs(camera: Camera, parts: ReliefPart[]) {
    const { gl } = this;
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.reliefs);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(0);
    gl.disableVertexAttribArray(1);
    gl.uniformMatrix4fv(this.reliefUniforms.matrix, false, camera.matrix([]));

    for (const { relief: { pos, colours, heights, light }, part } of parts) {
      const pixelWidth = 2 ** pos.level;
      const [x, , z] = camera.reliefOffset(part);
      // At the camera's own height, which is in the middle of what it draws, as it's looking down
      gl.uniform3f(this.reliefUniforms.offset, x, 0, z);
      gl.uniform1f(this.reliefUniforms.width, RELIEF_WIDTH * 2 ** part.level);
      // Where the part starts in the relief, and how wide it is, in the relief's pixels
      const across = 2 ** (pos.level - part.level);
      const size = RELIEF_WIDTH / across;
      gl.uniform3f(this.reliefUniforms.pixels,
        (part.x - pos.x * across) * size, (part.z - pos.z * across) * size, size);
      gl.uniform1f(this.reliefUniforms.pixelWidth, pixelWidth);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, colours);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, heights);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, light);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  draw(camera: Camera, tiles: DrawnTile[]) {
    const { gl } = this;
    gl.useProgram(this.blocks);
    gl.enable(gl.DEPTH_TEST);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(this.uniforms.matrix, false, camera.matrix(tiles));
    gl.uniform1f(this.uniforms.tipped, camera.tipped());

    gl.disable(gl.BLEND);
    gl.uniform1i(this.uniforms.translucent, 0);
    gl.uniform1i(this.uniforms.smoothEdges, this.smoothEdges ? 1 : 0);
    if (this.smoothEdges) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    for (const tile of tiles) this.drawFaces(camera, tile, tile.solid);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

    // These are drawn over what's behind them, without hiding each other
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.uniform1i(this.uniforms.translucent, 1);
    for (const tile of tiles) this.drawFaces(camera, tile, tile.translucent);
  }

  // Gives both programs the light, and lights the background with daylight
  private useLight() {
    const { gl, light: { daylight, blockLight, sky } } = this;
    for (const program of [this.blocks, this.reliefs]) {
      gl.useProgram(program);
      gl.uniform3f(gl.getUniformLocation(program, 'daylight'), ...daylight);
      gl.uniform3f(gl.getUniformLocation(program, 'blockLight'), ...blockLight);
    }
    // Reliefs are all under the sky, so only blocks need it
    gl.useProgram(this.blocks);
    gl.uniform1f(gl.getUniformLocation(this.blocks, 'sky'), sky);
    const [red, green, blue] = this.background;
    gl.clearColor(red * daylight[0], green * daylight[1], blue * daylight[2], 1);
  }

  // Gives the graphics chip a relief's pixels, on the texture unit that's active
  private uploadPixels(format: number, layout: number, type: number, pixels: ArrayBufferView): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, RELIEF_WIDTH, RELIEF_WIDTH);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RELIEF_WIDTH, RELIEF_WIDTH, layout, type, pixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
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
    // The first 4 words, then the light at its corners
    gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_INT, FACE_WORDS * 4, 0);
    gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, FACE_WORDS * 4, 16);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
  }
}

function link(gl: WebGL2RenderingContext, vertexShader: string, fragmentShader: string): WebGLProgram {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexShader));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentShader));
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
