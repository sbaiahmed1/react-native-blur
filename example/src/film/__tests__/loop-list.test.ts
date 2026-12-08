import { loopListSets } from '../loop-list';

const cases: [height: number, top: number, cycle: number][] = [
  [844, 122, 400],
  [1194, 99, 320],
  [2000, 150, 300],
  [700, 500, 200],
];

test.each(cases)(
  'on a %i point screen the copies cover it at both ends of the loop',
  (height, top, cycle) => {
    const { above, total } = loopListSets(height, top, cycle);
    expect(top - above * cycle).toBeLessThanOrEqual(0);
    expect(top + (total - above - 1) * cycle).toBeGreaterThanOrEqual(height);
  }
);

test('before the list is measured it draws four copies, one above', () => {
  expect(loopListSets(844, 122, 0)).toEqual({ above: 1, total: 4 });
});
