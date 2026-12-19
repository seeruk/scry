import { type Layer, SIDES } from '../looks/asset-pack';
import { LAYER_SIZE, SMALLEST_CELL } from '../looks/atlas';
import { ASKEW, SIDE_STEPS } from '../looks/faces';
import type { DrawnLooks } from '../looks/looks';
import { type Relief, RELIEF_WIDTH, type ReliefPos } from '../relief/relief';
import {
  FACE_WORDS, type LayerFaces, orderFor, ORDERS, runsBackToFront, runsShown, sectionOf, TILE_CHUNKS, TILE_WIDTH,
  type TilePos,
} from '../tile/mesh';
import type { BuiltTile } from '../tile/worker';
import { type AreaGrid, areaGrid, type PlacedArea } from './areas';
import type { Camera } from './camera';
import type { CaveCulling } from './cave-culling';
import { PixelReader } from './pixel-reader';
import { GpuTimer } from './gpu-timer';
import type { Colour, Light } from './lighting';
import type { Resolution, Settings } from './settings';
import {
  FACES_WIDTH, fragmentShader, NOTHING_PICKED, pickFragmentShader, RELIEF_FRAGMENT_SHADER, RELIEF_VERTEX_SHADER,
  SHAPES_WIDTH, SURFACE_STEPS, VERTEX_SHADER,
} from './shaders';

// Drawing at more than this many pixels for each CSS pixel is a lot slower, and looks much the same
const MAX_PIXEL_RATIO = 2;

// DrawnTile is a tile that's ready on the graphics chip
export interface DrawnTile {
  pos: TilePos;
  bottom: number;
  top: number;
  // chunkBottoms and chunkTops are how low and high the blocks in each of its chunks go, as a Mesh
  // has them
  chunkBottoms: Int16Array;
  chunkTops: Int16Array;
  bytes: number;
  faces: Record<Layer, Faces>;
  // orders has the other orders its translucent faces can be drawn in, as the Mesh's `orders` has
  // them, a texel for each face
  orders: WebGLTexture;
  // tints has the colours that faces are multiplied by, as a row of texels
  tints: WebGLTexture;
  layers: number;
}

// Faces is a layer of a tile's faces that's ready on the graphics chip
interface Faces {
  texture: WebGLTexture;
  ends: Uint32Array;
}

// Runs is what's drawn of a layer of a tile's faces, as the first vertex of each run, and how many
// vertices it has. It's kept until what it's worked out from changes: the `facing`s drawn, which
// `facings` has a bit for each of, the sections cave culling has seen in the tile, which `changes`
// counts, or its chunks on the screen, which `onScreen` has.
interface Runs {
  facings: number;
  changes: number;
  onScreen: Uint8Array;
  firsts: Int32Array;
  counts: Int32Array;
}

// The most runs of a layer of a tile's faces that are drawn. Each run is a draw of its own, which
// costs more than a few faces that can't be seen, so those with the fewest between them are joined.
const MOST_RUNS = 16;

// The texture units that the faces being drawn are on, their tile's tints, and the orders of its
// translucent faces
const FACES_UNIT = 5;
const TINTS_UNIT = 6;
const ORDERS_UNIT = 7;
// The texture units of which areas are in what's drawn, and of every area's colour
const AREAS_UNIT = 8;
const AREA_COLOURS_UNIT = 9;

// EDGE_WIDTH is how wide an area's edge is, in CSS pixels, unless that's wider than a block, or a
// relief's pixel
const EDGE_WIDTH = 2;

// How many vertices each face is drawn with, as 2 triangles. Faces are drawn without an index
// buffer, as Safari on an old iPad closed the page after drawing enough different parts of one.
const FACE_VERTICES = 6;

// BlockProgram draws the faces in one layer
interface BlockProgram {
  program: WebGLProgram;
  uniforms: Record<
    'matrix' | 'offset' | 'tipped' | 'smoothEdges' | 'daylight' | 'blockLight' | 'sky' | 'order' | 'corner'
      | 'hasAreas' | 'edgeWidth',
    WebGLUniformLocation | null
  >;
}

// AreasIn is which areas are in a tile or relief, on the graphics chip, for the areas that were
// drawn when it was made. Its texture is undefined if none of them are in it.
interface AreasIn {
  areas: PlacedArea[];
  texture: WebGLTexture | undefined;
}

const LAYERS: Layer[] = ['solid', 'cutout', 'translucent'];

// MOST_PICKED is the most pixels that can be picked at once
export const MOST_PICKED = 19;

// PickedBlock is where a block is in the world, and how high the surface of it that was picked is
export interface PickedBlock {
  x: number;
  y: number;
  z: number;
  surface: number;
}

const EAST = SIDES.indexOf('east');
const SOUTH = SIDES.indexOf('south');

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
  // timer times how long the graphics chip takes to draw frames
  readonly timer: GpuTimer;
  private readonly gl: WebGL2RenderingContext;
  private readonly blocks: Record<Layer, BlockProgram>;
  // picks find which block is at a pixel, for each layer
  private readonly picks: Record<Layer, BlockProgram>;
  private readonly picked: PixelReader;
  private readonly reliefs: WebGLProgram;
  private readonly multiDraw: WEBGL_multi_draw | null;
  private readonly runs = new WeakMap<Faces, Runs>();
  private readonly reliefUniforms: Record<
    'matrix' | 'offset' | 'width' | 'pixels' | 'pixelWidth' | 'daylight' | 'blockLight' | 'hasAreas' | 'edgeWidth',
    WebGLUniformLocation | null
  >;
  // mostFaces is how many faces fit in a texture
  private readonly mostFaces: number;
  // looks has the textures of what tiles are drawn with, once they've been given
  private looks: { shapes: WebGLTexture; atlas: WebGLTexture } | undefined;
  // areas are the areas that are drawn, and areasIn which of them are in each tile and relief.
  // noAreas stands in for the texture of what has none, and areaColours has each area's colour.
  private areas: PlacedArea[] = [];
  private readonly areasIn = new WeakMap<DrawnTile | DrawnRelief, AreasIn>();
  private readonly noAreas: WebGLTexture;
  private areaColours: WebGLTexture;
  private background: Colour = [0, 0, 0];
  private light: Light = { daylight: [1, 1, 1], blockLight: [1, 1, 1], sky: 0 };
  private resolution: Resolution;
  private smoothEdges: boolean;
  // size is the canvas's size on the page, in CSS pixels
  private size = { width: 1, height: 1 };

  // Throws if the browser can't use WebGL 2. Anti-aliasing can't be changed once it's made.
  constructor(
    private readonly canvas: HTMLCanvasElement,
    { antialiasing, smoothEdges }: Pick<Settings, 'antialiasing' | 'smoothEdges'>,
    resolution: Resolution,
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: antialiasing, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('this browser, or its graphics chip, can\'t use WebGL 2');
    this.gl = gl;
    this.timer = new GpuTimer(gl);

    this.reliefs = link(gl, RELIEF_VERTEX_SHADER, RELIEF_FRAGMENT_SHADER);
    gl.useProgram(this.reliefs);
    this.reliefUniforms = {
      matrix: gl.getUniformLocation(this.reliefs, 'matrix'),
      offset: gl.getUniformLocation(this.reliefs, 'offset'),
      width: gl.getUniformLocation(this.reliefs, 'width'),
      pixels: gl.getUniformLocation(this.reliefs, 'pixels'),
      pixelWidth: gl.getUniformLocation(this.reliefs, 'pixelWidth'),
      daylight: gl.getUniformLocation(this.reliefs, 'daylight'),
      blockLight: gl.getUniformLocation(this.reliefs, 'blockLight'),
      hasAreas: gl.getUniformLocation(this.reliefs, 'hasAreas'),
      edgeWidth: gl.getUniformLocation(this.reliefs, 'edgeWidth'),
    };
    gl.uniform1i(gl.getUniformLocation(this.reliefs, 'colours'), 2);
    gl.uniform1i(gl.getUniformLocation(this.reliefs, 'heights'), 3);
    gl.uniform1i(gl.getUniformLocation(this.reliefs, 'light'), 4);
    gl.uniform1i(gl.getUniformLocation(this.reliefs, 'areas'), AREAS_UNIT);
    gl.uniform1i(gl.getUniformLocation(this.reliefs, 'areaColours'), AREA_COLOURS_UNIT);
    // Every sampler needs a texture of its kind, even if it isn't read
    this.noAreas = this.uploadAreas(new Uint16Array(1), 1);
    this.areaColours = this.uploadAreaColours([]);

    this.blocks = {
      solid: linkBlocks(gl, fragmentShader('solid')),
      cutout: linkBlocks(gl, fragmentShader('cutout')),
      translucent: linkBlocks(gl, fragmentShader('translucent')),
    };
    this.picks = {
      solid: linkBlocks(gl, pickFragmentShader('solid')),
      cutout: linkBlocks(gl, pickFragmentShader('cutout')),
      translucent: linkBlocks(gl, pickFragmentShader('translucent')),
    };
    this.picked = new PixelReader(gl, MOST_PICKED);

    this.mostFaces = Math.floor(FACES_WIDTH * (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) * 4 / FACE_WORDS);
    this.multiDraw = gl.getExtension('WEBGL_multi_draw');
    // Values that are `flat` are the same at every corner of a face, so they can come from the
    // first, as they do in Metal. Safari on an old iPad slowed down with each draw, and crashed with
    // many, if they came from the last, as WebGL has them by default.
    const provokingVertex = gl.getExtension('WEBGL_provoking_vertex');
    provokingVertex?.provokingVertexWEBGL(provokingVertex.FIRST_VERTEX_CONVENTION_WEBGL);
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
  setResolution(resolution: Resolution) {
    this.resolution = resolution;
    this.resize(this.size.width, this.size.height);
  }

  // setSmoothEdges sets whether the edges of see-through parts of textures are blended, which they
  // only can be with anti-aliasing
  setSmoothEdges(smoothEdges: boolean) {
    this.smoothEdges = smoothEdges && this.gl.getContextAttributes()?.antialias === true;
  }

  // setLooks gives the graphics chip everything that tiles are drawn with, in place of what it had
  setLooks({ atlas, shapes }: DrawnLooks) {
    const { gl } = this;
    this.removeLooks();
    this.looks = { shapes: gl.createTexture(), atlas: gl.createTexture() };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.looks.shapes);
    const rows = Math.ceil(shapes.length / 4 / SHAPES_WIDTH);
    const padded = new Float32Array(rows * SHAPES_WIDTH * 4);
    padded.set(shapes);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, SHAPES_WIDTH, rows);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SHAPES_WIDTH, rows, gl.RGBA, gl.FLOAT, padded);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.looks.atlas);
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

  // removeLooks takes what tiles are drawn with off the graphics chip, if it has them
  removeLooks() {
    if (!this.looks) return;
    this.gl.deleteTexture(this.looks.shapes);
    this.gl.deleteTexture(this.looks.atlas);
    this.looks = undefined;
  }

  // add gives the graphics chip a tile, until it's removed
  add(pos: TilePos, { mesh, passages }: BuiltTile): DrawnTile {
    const bytes = LAYERS.reduce((sum, layer) => sum + mesh[layer].words.byteLength + mesh[layer].ends.byteLength, 0);
    const translucent = this.upload(mesh.translucent);
    return {
      pos, bottom: mesh.bottom, top: mesh.top, chunkBottoms: mesh.chunkBottoms, chunkTops: mesh.chunkTops,
      bytes: bytes + mesh.orders.byteLength + mesh.tints.byteLength + mesh.chunkBottoms.byteLength
        + mesh.chunkTops.byteLength + (passages?.byteLength ?? 0),
      faces: { solid: this.upload(mesh.solid), cutout: this.upload(mesh.cutout), translucent },
      orders: this.texelRows(mesh.orders, translucent.ends.at(-1) ?? 0, ORDERS),
      tints: this.uploadTints(mesh.tints),
      layers: mesh.layers,
    };
  }

  remove(tile: DrawnTile) {
    for (const layer of LAYERS) this.gl.deleteTexture(tile.faces[layer].texture);
    this.gl.deleteTexture(tile.orders);
    this.gl.deleteTexture(tile.tints);
    this.forgetAreasIn(tile);
  }

  // setAreas draws areas, from the next frame, in place of those that were drawn. Later ones are
  // drawn over earlier ones.
  setAreas(areas: PlacedArea[]) {
    this.areas = areas;
    this.gl.deleteTexture(this.areaColours);
    this.areaColours = this.uploadAreaColours(areas);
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
    this.forgetAreasIn(relief);
  }

  // drawReliefs draws parts of reliefs from straight above
  drawReliefs(camera: Camera, parts: ReliefPart[]) {
    const { gl } = this;
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.reliefs);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.uniformMatrix4fv(this.reliefUniforms.matrix, false, camera.matrix([]));
    this.useAreaColours();

    for (const { relief, part } of parts) {
      const { pos, colours, heights, light } = relief;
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
      gl.uniform1f(this.reliefUniforms.edgeWidth, EDGE_WIDTH / (camera.zoom * pixelWidth));
      this.useAreasIn(relief, reliefGrid(pos), this.reliefUniforms.hasAreas);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, colours);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, heights);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, light);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  // draw draws tiles, in only the sections `caves` has seen in them, if there's cave culling
  draw(camera: Camera, tiles: DrawnTile[], caves: CaveCulling | undefined) {
    const { gl } = this;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const matrix = camera.matrix(tiles);
    const shown = facingsShown(camera);
    const onScreen = tiles.map(tile => ({ tile, chunks: chunksOnScreen(camera, tile) }));

    gl.disable(gl.BLEND);
    this.drawLayer(camera, matrix, shown, onScreen, caves, 'solid');
    if (this.smoothEdges) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this.drawLayer(camera, matrix, shown, onScreen, caves, 'cutout');
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

    // These are drawn over what's behind them, without hiding each other, so they're drawn from the
    // back to the front
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const backToFront = onScreen.toSorted((a, b) => camera.nearness(a.tile.pos) - camera.nearness(b.tile.pos));
    this.drawLayer(camera, matrix, shown, backToFront, caves, 'translucent');
  }

  // startPick draws the blocks at up to `MOST_PICKED` pixels, measured from the screen's middle in
  // CSS pixels, off the screen, to find the one in front at each, as they're drawn in `draw`.
  // `finishPick` gives them once the graphics chip has drawn them, and only one pick can be started
  // at a time.
  startPick(
    camera: Camera, tiles: DrawnTile[], caves: CaveCulling | undefined, pixels: [right: number, down: number][],
  ) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.picked.framebuffer);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    this.picked.clear([0, 0, 0, NOTHING_PICKED]);
    const shown = facingsShown(camera);
    pixels.forEach((pixel, i) => {
      gl.viewport(i, 0, 1, 1);
      this.drawPixel(camera, tiles, caves, shown, pixel);
    });
    this.picked.startReading(pixels.length);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  // isPicking is whether a pick's been started, and not finished
  isPicking(): boolean {
    return this.picked.isReading();
  }

  // pickIsReady is whether the pick that's been started can be finished without waiting
  pickIsReady(): boolean {
    return this.picked.isReady();
  }

  // finishPick gives the block that was picked at each pixel, if there was one, once they're ready,
  // so another pick can be started
  finishPick(): (PickedBlock | undefined)[] {
    const pixels = this.picked.finishReading();
    return Array.from({ length: pixels.length / 4 }, (_, i) => {
      const [x, y, z, surface] = pixels.subarray(i * 4, i * 4 + 4);
      if (surface === NOTHING_PICKED) return undefined;
      return { x: x!, y: y!, z: z!, surface: surface! / SURFACE_STEPS };
    });
  }

  // Draws the blocks at a pixel, so the one in front fills the viewport
  private drawPixel(
    camera: Camera, tiles: DrawnTile[], caves: CaveCulling | undefined, shown: boolean[],
    [right, down]: [right: number, down: number],
  ) {
    const { gl } = this;
    const matrix = camera.pixelMatrix(tiles, right, down);
    const atPixel = tiles
      .map(tile => ({ tile, chunks: chunksOnScreen(camera, tile, [right, down]) }))
      .filter(({ chunks }) => chunks.some(Boolean));
    for (const layer of LAYERS) {
      const { program, uniforms } = this.picks[layer];
      gl.useProgram(program);
      gl.uniformMatrix4fv(uniforms.matrix, false, matrix);
      gl.uniform1i(uniforms.order, orderOf(layer, shown));
      for (const { tile, chunks } of atPixel) {
        gl.uniform2i(uniforms.corner, tile.pos.x * TILE_WIDTH, tile.pos.z * TILE_WIDTH);
        this.drawFaces(camera, tile, layer, findRuns(tile, layer, shown, caves, chunks), uniforms.offset);
      }
    }
  }

  // Gives every program the light, and lights the background with daylight
  private useLight() {
    const { gl, light: { daylight, blockLight, sky } } = this;
    for (const { program, uniforms } of Object.values(this.blocks)) {
      gl.useProgram(program);
      gl.uniform3f(uniforms.daylight, ...daylight);
      gl.uniform3f(uniforms.blockLight, ...blockLight);
      // Reliefs are all under the sky, so only blocks need it
      gl.uniform1f(uniforms.sky, sky);
    }
    gl.useProgram(this.reliefs);
    gl.uniform3f(this.reliefUniforms.daylight, ...daylight);
    gl.uniform3f(this.reliefUniforms.blockLight, ...blockLight);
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

  // Gives the graphics chip a layer of a tile's faces, leaving out any past the most a texture can
  // fit, which no tile should come close to
  private upload({ words, ends }: LayerFaces): Faces {
    const { mostFaces } = this;
    const count = Math.min(words.length / FACE_WORDS, mostFaces);
    if (count < words.length / FACE_WORDS) {
      console.warn(`A tile has ${words.length / FACE_WORDS} faces in a layer, so only ${mostFaces} of them are drawn`);
    }
    return { texture: this.texelRows(words, count, FACE_WORDS), ends: ends.map(end => Math.min(end, count)) };
  }

  // Gives the graphics chip `count` texels of numbers, with `perTexel` numbers in each, in rows
  // FACES_WIDTH wide
  private texelRows(numbers: Uint32Array, count: number, perTexel: 3 | 4): WebGLTexture {
    const { gl } = this;
    const [inside, layout] = perTexel === 4 ? [gl.RGBA32UI, gl.RGBA_INTEGER] : [gl.RGB32UI, gl.RGB_INTEGER];
    gl.activeTexture(gl.TEXTURE0 + FACES_UNIT);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, inside, FACES_WIDTH, Math.max(1, Math.ceil(count / FACES_WIDTH)));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    // Whole rows, then what's left in a row of its own
    const rows = Math.floor(count / FACES_WIDTH);
    const inRows = rows * FACES_WIDTH * perTexel;
    if (rows > 0) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FACES_WIDTH, rows, layout, gl.UNSIGNED_INT, numbers.subarray(0, inRows));
    }
    if (count > rows * FACES_WIDTH) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, rows, count - rows * FACES_WIDTH, 1, layout, gl.UNSIGNED_INT,
        numbers.subarray(inRows, count * perTexel));
    }
    return texture;
  }

  // Gives the graphics chip a tile's tints, as a row of texels with one for each
  private uploadTints(tints: Uint32Array): WebGLTexture {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + TINTS_UNIT);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const pixels = new Uint8Array(Math.max(1, tints.length) * 4);
    tints.forEach((tint, i) => pixels.set([tint >> 16 & 255, tint >> 8 & 255, tint & 255, 255], i * 4));
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, pixels.length / 4, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, pixels.length / 4, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  }

  // Draws every tile's faces in a layer, with the `facing`s that `shown` is true for
  private drawLayer(
    camera: Camera, matrix: Float32Array, shown: boolean[], tiles: TileOnScreen[], caves: CaveCulling | undefined,
    layer: Layer,
  ) {
    const { gl } = this;
    const { program, uniforms } = this.blocks[layer];
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.matrix, false, matrix);
    gl.uniform1f(uniforms.tipped, camera.tipped());
    gl.uniform1i(uniforms.smoothEdges, this.smoothEdges ? 1 : 0);
    gl.uniform1i(uniforms.order, orderOf(layer, shown));
    gl.uniform1f(uniforms.edgeWidth, EDGE_WIDTH / camera.zoom);
    this.useAreaColours();
    for (const { tile, chunks } of tiles) {
      this.useAreasIn(tile, tileGrid(tile.pos), uniforms.hasAreas);
      this.drawFaces(camera, tile, layer, this.runsOf(tile, layer, shown, caves, chunks), uniforms.offset);
    }
  }

  // Gives the graphics chip which areas are in a tile or relief, if it doesn't have them for the
  // areas that are drawn, and has them drawn with it
  private useAreasIn(drawn: DrawnTile | DrawnRelief, grid: AreaGrid, hasAreas: WebGLUniformLocation | null) {
    let areasIn = this.areasIn.get(drawn);
    if (areasIn?.areas !== this.areas) {
      this.forgetAreasIn(drawn);
      areasIn = { areas: this.areas, texture: this.uploadAreasIn(grid) };
      this.areasIn.set(drawn, areasIn);
    }
    const { gl } = this;
    gl.uniform1i(hasAreas, areasIn.texture ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0 + AREAS_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, areasIn.texture ?? this.noAreas);
  }

  // Gives the graphics chip which of the areas that are drawn are in each of a grid's cells, unless
  // there are none in any
  private uploadAreasIn(grid: AreaGrid): WebGLTexture | undefined {
    if (this.areas.length === 0) return undefined;
    const cells = areaGrid(this.areas, grid);
    return cells.some(area => area > 0) ? this.uploadAreas(cells, grid.size) : undefined;
  }

  // Takes which areas are in a tile or relief off the graphics chip, if it has them
  private forgetAreasIn(drawn: DrawnTile | DrawnRelief) {
    const texture = this.areasIn.get(drawn)?.texture;
    if (texture) this.gl.deleteTexture(texture);
    this.areasIn.delete(drawn);
  }

  // Gives the graphics chip which area's in each cell of a square grid, by rows from the north
  private uploadAreas(cells: Uint16Array, size: number): WebGLTexture {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + AREAS_UNIT);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16UI, size, size);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, size, size, gl.RED_INTEGER, gl.UNSIGNED_SHORT, cells);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  }

  // Gives the graphics chip the colour of each area, in rows FACES_WIDTH wide
  private uploadAreaColours(areas: PlacedArea[]): WebGLTexture {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + AREA_COLOURS_UNIT);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const width = Math.max(1, Math.min(areas.length, FACES_WIDTH));
    const rows = Math.max(1, Math.ceil(areas.length / FACES_WIDTH));
    const pixels = new Uint8Array(width * rows * 4);
    areas.forEach(({ colour }, i) => pixels.set([...rgbOf(colour), 255], i * 4));
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, rows);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  }

  // Has the areas drawn in their colours
  private useAreaColours() {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + AREA_COLOURS_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.areaColours);
  }

  private drawFaces(
    camera: Camera, tile: DrawnTile, layer: Layer, runs: Pick<Runs, 'firsts' | 'counts'>,
    offset: WebGLUniformLocation | null,
  ) {
    const { counts, firsts } = runs;
    if (counts.length === 0) return;
    const { gl } = this;
    gl.uniform3f(offset, ...camera.offset(tile.pos));
    gl.activeTexture(gl.TEXTURE0 + FACES_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, tile.faces[layer].texture);
    gl.activeTexture(gl.TEXTURE0 + TINTS_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, tile.tints);
    if (layer === 'translucent') {
      gl.activeTexture(gl.TEXTURE0 + ORDERS_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, tile.orders);
    }
    if (this.multiDraw) {
      this.multiDraw.multiDrawArraysWEBGL(gl.TRIANGLES, firsts, 0, counts, 0, counts.length);
      return;
    }
    counts.forEach((count, i) => gl.drawArrays(gl.TRIANGLES, firsts[i]!, count));
  }

  // Gives the runs of a layer of a tile's faces to draw, with the `facing`s that `shown` is true
  // for, in the sections cave culling has seen, if there's any, in the chunks that `onScreen` is
  // nonzero for. Translucent faces of every `facing` are drawn, from the back to the front, as the
  // graphics chip leaves out those that face away.
  private runsOf(
    tile: DrawnTile, layer: Layer, shown: boolean[], caves: CaveCulling | undefined, onScreen: Uint8Array,
  ): Runs {
    const faces = tile.faces[layer];
    const facings = shown.reduce((bits, isShown, facing) => isShown ? bits | 1 << facing : bits, 0);
    const changes = caves?.changesTo(tile) ?? 0;
    const kept = this.runs.get(faces);
    if (kept?.facings === facings && kept.changes === changes && sameBytes(kept.onScreen, onScreen)) return kept;
    const counted = { facings, changes, onScreen, ...findRuns(tile, layer, shown, caves, onScreen) };
    this.runs.set(faces, counted);
    return counted;
  }
}

// Gives which `facing`s are drawn. Faces that point away from the camera are left out, as their
// backs aren't drawn, but askew ones, i.e. those that don't point the same way as a side, are kept.
function facingsShown(camera: Camera): boolean[] {
  const shown = SIDE_STEPS.map(step => camera.canSeeFacing(step));
  shown[ASKEW] = true;
  return shown;
}

// Gives the order to draw a layer's faces in, as `orderFor` gives it, which is as they're stored
// unless they're translucent
function orderOf(layer: Layer, shown: boolean[]): number {
  return layer === 'translucent' ? orderFor(shown[EAST]!, shown[SOUTH]!) : 0;
}

// findRuns gives what's drawn of a layer of a tile's faces, as `runsOf` says
function findRuns(
  tile: DrawnTile, layer: Layer, shown: boolean[], caves: CaveCulling | undefined, onScreen: Uint8Array,
): Pick<Runs, 'firsts' | 'counts'> {
  const { ends } = tile.faces[layer];
  const seen = caves ? caves.seenIn(tile)! : everySection(tile);
  const sections = sectionsOnScreen(seen, onScreen);
  const runs = layer === 'translucent'
    ? runsBackToFront(ends, tile.layers, sections, shown[EAST]!, shown[SOUTH]!)
    : runsShown(ends, shown, sections, MOST_RUNS);
  return {
    firsts: Int32Array.from(runs, ([start]) => start * FACE_VERTICES),
    counts: Int32Array.from(runs, ([start, end]) => (end - start) * FACE_VERTICES),
  };
}

// TileOnScreen is a tile that's drawn, with which of its chunks could be on the screen
interface TileOnScreen {
  tile: DrawnTile;
  // chunks is nonzero for each chunk that could be on the screen, by the number `sectionOf` gives
  // its lowest section
  chunks: Uint8Array;
}

// Finds which of a tile's chunks could be on the screen, as nonzero, by the number `sectionOf`
// gives each one's lowest section. With a `pixel`, measured from the screen's middle in CSS pixels,
// only that pixel counts as the screen.
function chunksOnScreen(camera: Camera, tile: DrawnTile, pixel?: [right: number, down: number]): Uint8Array {
  const onScreen = new Uint8Array(TILE_CHUNKS * TILE_CHUNKS);
  for (let x = 0; x < TILE_CHUNKS; x++) {
    for (let z = 0; z < TILE_CHUNKS; z++) {
      const chunk = sectionOf(x, 0, z), bottom = tile.chunkBottoms[chunk]!, top = tile.chunkTops[chunk]!;
      if (bottom !== top && camera.canSeeChunk(tile.pos, x, z, bottom, top, pixel)) onScreen[chunk] = 1;
    }
  }
  return onScreen;
}

// Gives every one of a tile's sections, as nonzero, by the number `sectionOf` gives each
function everySection(tile: DrawnTile): Uint8Array {
  return new Uint8Array(tile.layers * TILE_CHUNKS * TILE_CHUNKS).fill(1);
}

// Gives which sections are both seen and in a chunk on the screen, as nonzero, by the number
// `sectionOf` gives each
function sectionsOnScreen(seen: Uint8Array, chunks: Uint8Array): Uint8Array {
  return seen.map((isSeen, section) => isSeen && chunks[section % chunks.length]!);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

// Makes the program that draws the faces in a layer
function linkBlocks(gl: WebGL2RenderingContext, fragmentShader: string): BlockProgram {
  const program = link(gl, VERTEX_SHADER, fragmentShader);
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, 'shapes'), 0);
  gl.uniform1i(gl.getUniformLocation(program, 'atlas'), 1);
  gl.uniform1i(gl.getUniformLocation(program, 'faces'), FACES_UNIT);
  gl.uniform1i(gl.getUniformLocation(program, 'tints'), TINTS_UNIT);
  gl.uniform1i(gl.getUniformLocation(program, 'orders'), ORDERS_UNIT);
  gl.uniform1i(gl.getUniformLocation(program, 'areas'), AREAS_UNIT);
  gl.uniform1i(gl.getUniformLocation(program, 'areaColours'), AREA_COLOURS_UNIT);
  return {
    program,
    uniforms: {
      matrix: gl.getUniformLocation(program, 'matrix'),
      offset: gl.getUniformLocation(program, 'offset'),
      tipped: gl.getUniformLocation(program, 'tipped'),
      smoothEdges: gl.getUniformLocation(program, 'smoothEdges'),
      daylight: gl.getUniformLocation(program, 'daylight'),
      blockLight: gl.getUniformLocation(program, 'blockLight'),
      sky: gl.getUniformLocation(program, 'sky'),
      order: gl.getUniformLocation(program, 'order'),
      corner: gl.getUniformLocation(program, 'corner'),
      hasAreas: gl.getUniformLocation(program, 'hasAreas'),
      edgeWidth: gl.getUniformLocation(program, 'edgeWidth'),
    },
  };
}

// tileGrid gives the grid of a tile's blocks, with a block around it on each side
function tileGrid({ x, z }: TilePos): AreaGrid {
  return { west: x * TILE_WIDTH - 1, north: z * TILE_WIDTH - 1, size: TILE_WIDTH + 2, scale: 1 };
}

// reliefGrid gives the grid of a relief's pixels, with a pixel around it on each side
function reliefGrid({ level, x, z }: ReliefPos): AreaGrid {
  const scale = 2 ** level, width = RELIEF_WIDTH * scale;
  return { west: x * width - scale, north: z * width - scale, size: RELIEF_WIDTH + 2, scale };
}

// rgbOf gives the red, green, and blue of a colour, as `#rrggbb`, from 0 to 255 each
function rgbOf(colour: string): [red: number, green: number, blue: number] {
  return [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16)) as [number, number, number];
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
