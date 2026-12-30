import { fitScale } from '../fit-scale';

const film = { size: 76, apart: 60, spacing: 36 };

test('keeps the buttons as they are when the screen fits them apart', () => {
  expect(fitScale(film, 390)).toEqual(film);
});

test('shrinks size, distance and merge spacing together on a narrow screen', () => {
  const fitted = fitScale(film, 310);
  const k = (310 - 32) / 348;
  expect(fitted.size).toBeCloseTo(76 * k);
  expect(fitted.apart).toBeCloseTo(60 * k);
  expect(fitted.spacing).toBeCloseTo(36 * k);
  expect(3 * fitted.size + 2 * fitted.apart + 32).toBeCloseTo(310);
});

test('keeps the buttons as they are in a pre-rendered page, where the width is 0', () => {
  expect(fitScale(film, 0)).toEqual(film);
});
