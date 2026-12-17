// PixelReader has a pixel of 4 whole numbers, with a depth, that's drawn off the screen, and reads
// it back from the graphics chip without waiting for it. Waiting would hold the page up until the
// graphics chip had drawn everything before it.
export class PixelReader {
  // framebuffer is what to draw the pixel on
  readonly framebuffer: WebGLFramebuffer;
  private readonly buffer: WebGLBuffer;
  private fence: WebGLSync | undefined;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    const colour = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA32I, 1, 1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 1, 1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, Int32Array.BYTES_PER_ELEMENT * 4, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }

  // clear sets the pixel to 0s, as far away as it can be. The framebuffer has to be bound.
  clear() {
    this.gl.clearBufferiv(this.gl.COLOR, 0, new Int32Array(4));
    this.gl.clearBufferfv(this.gl.DEPTH, 0, [1]);
  }

  // startReading asks for the pixel once it's drawn. The framebuffer has to be bound.
  startReading() {
    const { gl } = this;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.readPixels(0, 0, 1, 1, gl.RGBA_INTEGER, gl.INT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
    // Without it, the graphics chip might not be told to start until more's drawn
    gl.flush();
  }

  // isReading is whether the pixel's been asked for, and not read yet
  isReading(): boolean {
    return this.fence !== undefined;
  }

  // isReady is whether the pixel that's been asked for can be read without waiting
  isReady(): boolean {
    return this.fence !== undefined && this.gl.getSyncParameter(this.fence, this.gl.SYNC_STATUS) === this.gl.SIGNALED;
  }

  // finishReading gives the pixel that was asked for, once it's ready, so another can be asked for
  finishReading(): Int32Array {
    const { gl } = this;
    const pixel = new Int32Array(4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixel);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteSync(this.fence!);
    this.fence = undefined;
    return pixel;
  }
}
