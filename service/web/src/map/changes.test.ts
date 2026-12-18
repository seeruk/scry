import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type Change, ChangeStream } from './changes';

// FakeSource stands in for the browser's EventSource, and keeps every one that's made
class FakeSource extends EventTarget {
  static readonly CLOSED = 2;
  static made: FakeSource[] = [];
  readyState = 1;

  constructor(readonly url: string) {
    super();
    FakeSource.made.push(this);
  }

  close() {
    this.readyState = FakeSource.CLOSED;
  }

  send(name: string, id: string, data: object) {
    this.dispatchEvent(new MessageEvent(name, { lastEventId: id, data: JSON.stringify(data) }));
  }
}

beforeEach(() => {
  FakeSource.made = [];
  vi.stubGlobal('EventSource', FakeSource);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function openStream() {
  const received: Change[] = [];
  const stream = new ChangeStream('one', change => received.push(change));
  stream.open();
  return { stream, received, source: FakeSource.made[0]! };
}

test('changes are given as the service sends them', () => {
  const { received, source } = openStream();
  source.send('tiles', '5', { map: 'overworld', positions: [[1, -2]] });
  source.send('reliefs', '6', { map: 'overworld', level: 3, positions: [[0, 4]] });
  expect(received).toEqual([
    { kind: 'tiles', map: 'overworld', positions: [{ x: 1, z: -2 }] },
    { kind: 'reliefs', map: 'overworld', positions: [{ level: 3, x: 0, z: 4 }] },
  ]);
});

test('reliefs at the bottom level are at level 0', () => {
  const { received, source } = openStream();
  source.send('reliefs', '5', { map: 'overworld', positions: [[0, 0]] });
  expect(received[0]?.positions).toEqual([{ level: 0, x: 0, z: 0 }]);
});

test('one opened again catches up from the last change it heard of', () => {
  const { stream, source } = openStream();
  source.send('ready', '7', {});
  stream.close();
  stream.open();
  expect(source.readyState).toBe(FakeSource.CLOSED);
  expect(FakeSource.made.map(made => made.url)).toEqual(['/worlds/one/events', '/worlds/one/events?since=7']);
});

test("changes it's catching up on leave it where it was, as they have no IDs", () => {
  const { stream, source } = openStream();
  source.send('ready', '7', {});
  stream.close();
  stream.open();
  FakeSource.made[1]!.send('tiles', '', { map: 'overworld', positions: [[0, 0]] });
  stream.close();
  stream.open();
  expect(FakeSource.made[2]?.url).toBe('/worlds/one/events?since=7');
});

test('one the service refused is opened again later', () => {
  const { source } = openStream();
  source.close();
  source.dispatchEvent(new Event('error'));
  vi.advanceTimersByTime(10_000);
  expect(FakeSource.made).toHaveLength(2);
});
