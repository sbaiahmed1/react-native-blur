import { FILM_HOLD_MS, FILM_LOOP_MS, filmPhase } from '../timeline';

test('the loop is six seconds after a one second hold', () => {
  expect(FILM_LOOP_MS).toBe(6000);
  expect(FILM_HOLD_MS).toBe(1000);
});

test('holds still before the loop starts', () => {
  expect(filmPhase(0)).toBe(0);
  expect(filmPhase(999)).toBe(0);
});

test('runs one loop after the hold and wraps', () => {
  expect(filmPhase(1000)).toBe(0);
  expect(filmPhase(4000)).toBeCloseTo(0.5);
  expect(filmPhase(6999)).toBeCloseTo(5999 / 6000);
  expect(filmPhase(7000)).toBe(0);
});

test('a custom loop and hold scale the phase', () => {
  expect(filmPhase(300, 400, 100)).toBeCloseTo(0.5);
});
