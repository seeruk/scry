import { expect, test } from 'vitest';
import { Loader } from './loader';

// Squares are numbers here, which are their own keys, and each takes a byte
function loaderOf(maxLoading: number) {
  const asked: number[] = [], dropped: number[] = [], removed: number[] = [];
  const loader = new Loader<number, { pos: number; bytes: number }>(
    String, pos => asked.push(pos), drawn => removed.push(drawn.pos), maxLoading, 100, pos => dropped.push(pos));
  return { loader, asked, dropped, removed };
}

test('only so many are asked for at once, in the order they are wanted', () => {
  const { loader, asked } = loaderOf(2);
  loader.load([1, 2, 3]);
  expect(asked).toEqual([1, 2]);
});

test("those wanted when there's room are asked for, so ones that are no longer wanted never are", () => {
  const { loader, asked } = loaderOf(2);
  loader.load([1, 2, 3]);
  loader.add(1, { pos: 1, bytes: 1 });
  loader.load([4, 2]);
  expect(asked).toEqual([1, 2, 4]);
});

test("those that are loading but aren't wanted are asked to be dropped, once", () => {
  const { loader, dropped } = loaderOf(2);
  loader.load([1, 2]);
  loader.load([2]);
  loader.load([2, 3]);
  expect(dropped).toEqual([1]);
});

test('one that was dropped makes room once it is forgotten, and can be asked for again', () => {
  const { loader, asked } = loaderOf(2);
  loader.load([1, 2]);
  loader.load([2, 3]);
  expect(asked).toEqual([1, 2]);
  loader.forgetDropped(1);
  loader.load([2, 3]);
  loader.add(3, { pos: 3, bytes: 1 });
  loader.load([1, 2]);
  expect(asked).toEqual([1, 2, 3, 1]);
});

test("one that's built anyway after it's asked to be dropped is kept", () => {
  const { loader } = loaderOf(2);
  loader.load([1]);
  loader.load([]);
  loader.add(1, { pos: 1, bytes: 1 });
  loader.forgetDropped(1);
  expect(loader.get(1)).toEqual({ pos: 1, bytes: 1 });
});

test('every one that is loading is asked to be dropped once the loader is no longer needed', () => {
  const { loader, dropped } = loaderOf(2);
  loader.load([1, 2]);
  loader.removeAll();
  expect(dropped).toEqual([1, 2]);
});

test("one that's changed is asked for again after those that are missing, and drawn until it's back", () => {
  const { loader, asked } = loaderOf(2);
  loader.load([1]);
  loader.add(1, { pos: 1, bytes: 1 });
  loader.outdate(1);
  loader.load([1, 2]);
  expect(asked).toEqual([1, 2, 1]);
  expect(loader.get(1)).toEqual({ pos: 1, bytes: 1 });
});

test('one that comes back after it changed takes the old one off the graphics chip', () => {
  const { loader, removed } = loaderOf(2);
  loader.load([1]);
  loader.add(1, { pos: 1, bytes: 1 });
  loader.outdate(1);
  loader.load([1]);
  loader.add(1, { pos: 1, bytes: 2 });
  expect(removed).toEqual([1]);
  expect(loader.get(1)).toEqual({ pos: 1, bytes: 2 });
});

test("one that's off the screen when it changes is only asked for again once it's wanted", () => {
  const { loader, asked } = loaderOf(2);
  loader.load([1]);
  loader.add(1, { pos: 1, bytes: 1 });
  loader.outdate(1);
  loader.load([2]);
  expect(asked).toEqual([1, 2]);
});

test('one that changes while it loads is asked for again once it has', () => {
  const { loader, asked } = loaderOf(2);
  loader.load([1]);
  loader.outdate(1);
  loader.add(1, { pos: 1, bytes: 1 });
  loader.load([1]);
  expect(asked).toEqual([1, 1]);
});

test('one with nothing explored that changes is asked for again like a new one', () => {
  const { loader, asked } = loaderOf(2);
  loader.load([1]);
  loader.add(1, undefined);
  loader.outdate(1);
  expect(loader.get(1)).toBeUndefined();
  loader.load([1]);
  expect(asked).toEqual([1, 1]);
});

test("one that's dropped while it loads again is drawn as it was", () => {
  const { loader, dropped } = loaderOf(2);
  loader.load([1]);
  loader.add(1, { pos: 1, bytes: 1 });
  loader.outdate(1);
  loader.load([1]);
  loader.load([]);
  loader.forgetDropped(1);
  expect(dropped).toEqual([1]);
  expect(loader.get(1)).toEqual({ pos: 1, bytes: 1 });
});
