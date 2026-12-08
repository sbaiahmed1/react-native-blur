import { filmIris } from '../iris-geometry';

const SCREENS = [
  { name: 'iPhone 17e', width: 390, height: 844 },
  { name: 'Pixel 10a', width: 412, height: 915 },
  { name: 'landscape tablet', width: 1180, height: 820 },
];

test.each(SCREENS)(
  'the disc covers every corner of $name',
  ({ width, height }) => {
    const { cx, cy, radius } = filmIris(width, height);
    const corners = [
      [0, 0],
      [width, 0],
      [0, height],
      [width, height],
    ] as const;
    for (const [x, y] of corners) {
      expect(Math.hypot(x - cx, y - cy)).toBeLessThan(radius);
    }
  }
);

test('the opening sits centered across, a quarter down, a third of the width wide', () => {
  const { cx, cy, opening } = filmIris(390, 844);
  expect(cx).toBe(195);
  expect(cy).toBe(211);
  expect(opening).toBeCloseTo(132.6);
});
