// TimerQuery has the constants that WebGL's extension for timing the graphics chip adds. Not every
// browser has the extension.
interface TimerQuery {
  readonly TIME_ELAPSED_EXT: GLenum;
  readonly GPU_DISJOINT_EXT: GLenum;
}

// GpuTimer times how long the graphics chip takes to draw frames, in browsers that can
export class GpuTimer {
  private readonly timerQuery: TimerQuery | null;
  // pending has the queries for frames that the graphics chip hasn't finished timing, oldest first
  private pending: { query: WebGLQuery; drawn: number }[] = [];
  // times has how long each recent frame took, and when it was drawn, in milliseconds
  private times: { drawn: number; time: number }[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.timerQuery = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQuery | null;
  }

  // measure times the frame that `draw` draws, at `now`, in milliseconds. The times of earlier
  // frames are collected first, as the graphics chip finishes them a frame or two later.
  measure(now: number, draw: () => void) {
    this.collect(now);
    if (!this.timerQuery) {
      draw();
      return;
    }
    const query = this.gl.createQuery();
    this.gl.beginQuery(this.timerQuery.TIME_ELAPSED_EXT, query);
    draw();
    this.gl.endQuery(this.timerQuery.TIME_ELAPSED_EXT);
    this.pending.push({ query, drawn: now });
  }

  // averageTime gives how long the frames drawn in the second before `now` took on average, in
  // milliseconds, or undefined if none have been timed, e.g. as the browser can't
  averageTime(now: number): number | undefined {
    const times = this.times.filter(({ drawn }) => drawn > now - 1000);
    if (times.length === 0) return undefined;
    return times.reduce((sum, { time }) => sum + time, 0) / times.length;
  }

  // Collects the times that the graphics chip has finished, and forgets those from before the
  // second before `now`. If it's been interrupted, e.g. by another app, every time that's pending
  // is thrown away, as they can't be trusted.
  private collect(now: number) {
    const { gl, timerQuery } = this;
    this.times = this.times.filter(({ drawn }) => drawn > now - 1000);
    if (!timerQuery) return;
    const interrupted = gl.getParameter(timerQuery.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length > 0) {
      const { query, drawn } = this.pending[0]!;
      if (!interrupted && !(gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) as boolean)) return;
      if (!interrupted && drawn > now - 1000) {
        this.times.push({ drawn, time: (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6 });
      }
      gl.deleteQuery(query);
      this.pending.shift();
    }
  }
}
