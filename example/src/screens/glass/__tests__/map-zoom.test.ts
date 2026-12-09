import { PAN, panReach } from '../map-zoom';

test('the map holds still at the lowest zoom, where a pan would show its edge', () => {
  expect(panReach(1)).toBe(0);
});

test('the map pans fully from one zoom step in', () => {
  expect(panReach(1.25)).toBe(PAN);
  expect(panReach(1.75)).toBe(PAN);
});
