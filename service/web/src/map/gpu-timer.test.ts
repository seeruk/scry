import { expect, test } from 'vitest';
import { GpuTimer } from './gpu-timer';

// FakeQuery is a frame's timer query, with its time in nanoseconds once the chip's finished it
interface FakeQuery {
  time?: number;
}

// fakeGl stands in for the parts of WebGL that the timer uses, with the timer query extension
// unless `hasTimerQuery` is false
function fakeGl(hasTimerQuery = true) {
  const queries: FakeQuery[] = [];
  const gl = {
    QUERY_RESULT: 1, QUERY_RESULT_AVAILABLE: 2,
    interrupted: false,
    getExtension: () => hasTimerQuery ? { TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 } : null,
    getParameter: () => gl.interrupted,
    createQuery: () => {
      const query: FakeQuery = {};
      queries.push(query);
      return query;
    },
    beginQuery: () => undefined,
    endQuery: () => undefined,
    deleteQuery: () => undefined,
    getQueryParameter: (query: FakeQuery, name: number) =>
      name === gl.QUERY_RESULT ? query.time : query.time !== undefined,
  };
  return { gl, queries, timer: new GpuTimer(gl as unknown as WebGL2RenderingContext) };
}

test('averages the times of the frames from the last second that the chip has finished', () => {
  const { queries, timer } = fakeGl();
  for (const now of [100, 200, 300]) timer.measure(now, () => undefined);
  queries[0]!.time = 2e6;
  queries[1]!.time = 4e6;
  timer.measure(400, () => undefined);
  expect(timer.averageTime(500)).toBe(3);
});

test('forgets frames from before the last second', () => {
  const { queries, timer } = fakeGl();
  timer.measure(100, () => undefined);
  queries[0]!.time = 2e6;
  timer.measure(1500, () => undefined);
  queries[1]!.time = 4e6;
  timer.measure(1600, () => undefined);
  expect(timer.averageTime(1700)).toBe(4);
  expect(timer.averageTime(3000)).toBeUndefined();
});

test("throws away times from when the chip's been interrupted", () => {
  const { gl, queries, timer } = fakeGl();
  timer.measure(100, () => undefined);
  queries[0]!.time = 2e6;
  gl.interrupted = true;
  timer.measure(200, () => undefined);
  expect(timer.averageTime(300)).toBeUndefined();
});

test("still draws in browsers that can't time frames, but gives no time", () => {
  const { timer } = fakeGl(false);
  let drawn = false;
  timer.measure(100, () => drawn = true);
  expect(drawn).toBe(true);
  expect(timer.averageTime(200)).toBeUndefined();
});
