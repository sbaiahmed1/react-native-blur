import {
  advanceFilm,
  FILM_HOLD_MS,
  FILM_LOOP_MS,
  FILM_MAX_FRAME_MS,
  filmPhase,
} from '../timeline';

test('the loop is six seconds after a one second hold', () => {
  expect(FILM_LOOP_MS).toBe(6000);
  expect(FILM_HOLD_MS).toBe(1000);
});

const phase = (ms: number) => filmPhase(ms, FILM_LOOP_MS, FILM_HOLD_MS);

test('holds still before the loop starts', () => {
  expect(phase(0)).toBe(0);
  expect(phase(999)).toBe(0);
});

test('runs one loop after the hold and wraps', () => {
  expect(phase(1000)).toBe(0);
  expect(phase(4000)).toBeCloseTo(0.5);
  expect(phase(6999)).toBeCloseTo(5999 / 6000);
  expect(phase(7000)).toBe(0);
});

test('a custom loop and hold scale the phase', () => {
  expect(filmPhase(300, 400, 100)).toBeCloseTo(0.5);
});

test('film time moves with each frame and stands still while paused', () => {
  expect(advanceFilm(1200, 16, true, FILM_MAX_FRAME_MS)).toBe(1216);
  expect(advanceFilm(1200, 16, false, FILM_MAX_FRAME_MS)).toBe(1200);
});

test('the first frame adds no time', () => {
  expect(advanceFilm(0, null, true, FILM_MAX_FRAME_MS)).toBe(0);
});

test('a frame after the page was hidden counts as one short frame', () => {
  expect(advanceFilm(1200, 30_000, true, FILM_MAX_FRAME_MS)).toBe(
    1200 + FILM_MAX_FRAME_MS
  );
});
