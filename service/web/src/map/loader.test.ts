import { expect, test } from 'vitest';
import { Loader } from './loader';

// Squares are numbers here, which are their own keys, and each takes a byte
function loaderOf(maxLoading: number) {
  const asked: number[] = [], dropped: number[] = [];
  const loader = new Loader<number, { pos: number; bytes: number }>(
    String, pos => asked.push(pos), () => {}, maxLoading, 100, pos => dropped.push(pos));
  return { loader, asked, dropped };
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
