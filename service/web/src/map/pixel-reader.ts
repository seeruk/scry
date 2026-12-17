// PixelReader has a row of pixels of 4 whole numbers, with depths, that's drawn off the screen, and
// reads them back from the graphics chip without waiting for it. Waiting would hold the page up
// until the graphics chip had drawn everything before them.
export class PixelReader {
  // framebuffer is what to draw the pixels on
  readonly framebuffer: WebGLFramebuffer;
  private readonly buffer: WebGLBuffer;
  private fence: WebGLSync | undefined;
  // reading is how many pixels have been asked for
  private reading = 0;

  // width is how many pixels there are
  constructor(private readonly gl: WebGL2RenderingContext, width: number) {
    this.framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    const colour = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA32I, width, 1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, 1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, Int32Array.BYTES_PER_ELEMENT * 4 * width, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }

  // clear sets the pixels to some numbers, as far away as they can be. The framebuffer has to be
  // bound.
  clear(numbers: [number, number, number, number]) {
    this.gl.clearBufferiv(this.gl.COLOR, 0, numbers);
    this.gl.clearBufferfv(this.gl.DEPTH, 0, [1]);
  }

  // startReading asks for the first `count` pixels once they're drawn. The framebuffer has to be
  // bound.
  startReading(count: number) {
    const { gl } = this;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.readPixels(0, 0, count, 1, gl.RGBA_INTEGER, gl.INT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
    this.reading = count;
    // Without it, the graphics chip might not be told to start until more's drawn
    gl.flush();
  }

  // isReading is whether pixels have been asked for, and not read yet
  isReading(): boolean {
    return this.fence !== undefined;
  }

  // isReady is whether the pixels that have been asked for can be read without waiting
  isReady(): boolean {
    return this.fence !== undefined && this.gl.getSyncParameter(this.fence, this.gl.SYNC_STATUS) === this.gl.SIGNALED;
  }

  // finishReading gives the pixels that were asked for, 4 numbers each, once they're ready, so more
  // can be asked for
  finishReading(): Int32Array {
    const { gl } = this;
    const pixels = new Int32Array(4 * this.reading);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteSync(this.fence!);
    this.fence = undefined;
    return pixels;
  }
}
