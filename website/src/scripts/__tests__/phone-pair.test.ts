import { expect, test } from 'vitest';

import { resyncTarget } from '../phone-pair';

test('a follower within the tolerance stays where it is', () => {
  expect(resyncTarget(3.0, 3.02, 6)).toBeNull();
});

test('a follower that drifted seeks to the leader', () => {
  expect(resyncTarget(3.0, 3.4, 6)).toBe(3.0);
  expect(resyncTarget(3.0, 2.5, 6)).toBe(3.0);
});

test('the loop wrap does not count as drift', () => {
  expect(resyncTarget(0.01, 5.99, 6)).toBeNull();
  expect(resyncTarget(5.99, 0.01, 6)).toBeNull();
});
