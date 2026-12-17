import { expect, test } from 'vitest';
import type { Reply, Request } from '../tile/worker';
import { workerCount, Workers } from './workers';

// FakeWorker keeps what it's asked for, and replies when it's told to
class FakeWorker {
  readonly asked: Request[] = [];
  onmessage: ((event: { data: Reply }) => void) | undefined;

  postMessage(request: Request) {
    this.asked.push(request);
  }

  reply(data: Reply) {
    this.onmessage!({ data });
  }
}

function tile(x: number): Request {
  const options = { smoothLighting: true, showMissing: false };
  return { kind: 'tile', world: 'one', map: 'overworld', pos: { x, z: 0 }, options, passages: false };
}

function poolOf(count: number): { workers: Workers; fakes: FakeWorker[]; received: Reply[] } {
  const fakes: FakeWorker[] = [], received: Reply[] = [];
  const workers = new Workers(count, () => {
    const fake = new FakeWorker();
    fakes.push(fake);
    return fake as unknown as Worker;
  }, reply => received.push(reply));
  return { workers, fakes, received };
}

test('tiles go to whichever worker has the fewest left to build, and everything else to the first', () => {
  const { workers, fakes } = poolOf(3);
  workers.ask({ kind: 'looks', world: 'one' });
  for (let x = 0; x < 4; x++) workers.ask(tile(x));
  fakes[1]!.reply({ kind: 'tile', world: 'one', map: 'overworld', pos: { x: 1, z: 0 }, tile: undefined });
  fakes[2]!.reply({ kind: 'failed', request: tile(2), reason: 'gone' });
  workers.ask(tile(4));
  workers.ask(tile(5));

  expect(fakes.map(fake => fake.asked.map(request => request.kind === 'tile' ? request.pos.x : request.kind)))
    .toEqual([['looks', 0, 3], [1, 4], [2, 5]]);
});

test('a tile is dropped by the worker it was given to, until it replies about it', () => {
  const { workers, fakes } = poolOf(2);
  workers.ask(tile(0));
  workers.ask(tile(1));
  workers.ask({ kind: 'drop', world: 'one', map: 'overworld', pos: { x: 1, z: 0 } });
  fakes[1]!.reply({ kind: 'dropped', world: 'one', map: 'overworld', pos: { x: 1, z: 0 } });
  workers.ask({ kind: 'drop', world: 'one', map: 'overworld', pos: { x: 1, z: 0 } });
  workers.ask(tile(2));

  expect(fakes.map(fake => fake.asked.map(request => request.kind))).toEqual([['tile'], ['tile', 'drop', 'tile']]);
});

test("a tile is only dropped by the world it's in", () => {
  const { workers, fakes } = poolOf(2);
  workers.ask(tile(0));
  workers.ask({ kind: 'drop', world: 'two', map: 'overworld', pos: { x: 0, z: 0 } });

  expect(fakes.map(fake => fake.asked.map(request => request.kind))).toEqual([['tile'], []]);
});

test("every worker's replies are received", () => {
  const { fakes, received } = poolOf(2);
  fakes[1]!.reply({ kind: 'clocks', world: 'one', times: [] });
  expect(received).toEqual([{ kind: 'clocks', world: 'one', times: [] }]);
});

test('each worker is given 2 tiles at once', () => {
  expect(poolOf(3).workers.tilesAtOnce).toBe(6);
});

test("there's a worker for each core but the page's, but at least one, and no more than 4", () => {
  expect([1, 2, 4, 16].map(cores => workerCount(cores, false))).toEqual([1, 1, 3, 4]);
});

test('devices that are low on memory have no more than 2 workers', () => {
  expect([2, 16].map(cores => workerCount(cores, true))).toEqual([1, 2]);
});
