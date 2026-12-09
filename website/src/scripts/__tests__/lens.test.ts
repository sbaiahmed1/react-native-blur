import { expect, test } from 'vitest';

import { drift, follow, type Point } from '../lens';

test('the lens covers the same distance at 60 and 120 frames per second', () => {
  const run = (frames: number, elapsed: number) => {
    let lens: Point = { x: 0, y: 0 };
    for (let i = 0; i < frames; i++) lens = follow(lens, { x: 1, y: 0.5 }, elapsed);
    return lens;
  };
  expect(run(12, 16).x).toBeCloseTo(run(24, 8).x);
  expect(run(12, 16).y).toBeCloseTo(run(24, 8).y);
});

test('the lens never overshoots, also after a long pause', () => {
  expect(follow({ x: 0, y: 0 }, { x: 1, y: 1 }, 60_000)).toEqual({ x: 1, y: 1 });
});

test('the lens stays over the digits when it drifts', () => {
  for (let now = 0; now < 60_000; now += 100) {
    const { x, y } = drift(now);
    expect(Math.abs(x - 0.5)).toBeLessThan(0.3);
    expect(Math.abs(y - 0.5)).toBeLessThan(0.2);
  }
});
