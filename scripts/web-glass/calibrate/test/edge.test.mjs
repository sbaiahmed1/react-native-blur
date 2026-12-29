import assert from 'node:assert/strict';
import test from 'node:test';
import { erf, fitEdge, progressiveSigma } from '../util/edge.mjs';
import { createImage } from '../util/png.mjs';

// A step blurred by a Gaussian of `sigma` px, as 8-bit samples: what a blur
// makes of a sharp edge between two levels. Sample i is at i + 0.5.
const exact = (x) => {
  // erf by its series, independent of the approximation under test.
  let sum = x;
  let term = x;
  for (let n = 1; n < 80; n++) {
    term *= (-x * x) / n;
    sum += term / (2 * n + 1);
  }
  return (2 / Math.sqrt(Math.PI)) * sum;
};
const cdf = (z) => (Math.abs(z) > 5 ? (z < 0 ? 0 : 1) : 0.5 * (1 + exact(z / Math.SQRT2)));
const blurredStep = (length, centre, sigma, lo, hi) =>
  Float64Array.from({ length }, (_, i) => Math.round(lo + (hi - lo) * (sigma === 0 ? (i + 0.5 < centre ? 0 : 1) : cdf((i + 0.5 - centre) / sigma))));

test('erf matches its series', () => {
  for (const x of [-2.5, -1, -0.3, 0, 0.1, 0.5, 1, 1.7, 3]) {
    assert.ok(Math.abs(erf(x) - exact(x)) < 2e-7, `erf(${x})`);
  }
});

test('the fit recovers sigma from 0.5 to 150 px, whatever the levels and the side of the edge', () => {
  for (const sigma of [0.5, 1, 2, 5, 12, 30, 75, 150]) {
    for (const [lo, hi] of [[0, 255], [228, 31], [40, 180]]) {
      // 1560 px is a view 520 pt across, the widest of the dev scenes.
      const fit = fitEdge(blurredStep(1560, 780, sigma, lo, hi), 780);
      assert.ok(fit, `no fit at sigma ${sigma}`);
      assert.ok(Math.abs(fit.sigma - sigma) < Math.max(0.03 * sigma, 0.12), `sigma ${sigma} with levels ${lo}/${hi} came back as ${fit.sigma}`);
      assert.ok(Math.abs(fit.lo - lo) < 2 && Math.abs(fit.hi - hi) < 2);
      assert.equal(fit.truncated, false);
    }
  }
});

test('the fit finds an edge that is a few px from where it should be', () => {
  const fit = fitEdge(blurredStep(1068, 537.4, 20, 10, 240), 534);
  assert.ok(Math.abs(fit.centre - 537.4) < 0.3);
  assert.ok(Math.abs(fit.sigma - 20) < 0.5);
});

test('a sharp edge reads as no blur', () => {
  const fit = fitEdge(blurredStep(1068, 534, 0, 0, 255), 534);
  assert.ok(fit.sigma < 0.35, `a sharp edge came back as sigma ${fit.sigma}`);
});

test('a profile that never flattens is marked truncated', () => {
  // 1068 px across and a blur of 400 px: only the middle of the step shows.
  const fit = fitEdge(blurredStep(1068, 534, 400, 0, 255), 534);
  assert.equal(fit.truncated, true);
  // The levels may not leave 0 to 255, which keeps sigma from running away.
  assert.ok(fit.sigma > 250 && fit.sigma < 600, `sigma ${fit.sigma}`);
});

test('a flat profile has no edge', () => {
  assert.equal(fitEdge(new Float64Array(600).fill(128), 300), null);
});

// The edges backdrop under one progressive view whose blur follows `sigmaAt`,
// a function of the place along the fade (0 to 1 from the view's top or left)
// that gives sigma in pt. A tint lifts black and lowers white under the view.
function scene(view, vertical, sigmaAt) {
  const image = createImage(1170, 1800);
  const sharp = (x, y) => (x < 585 === y < 900 ? 0 : 255);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const px = (x + 0.5) / 3;
      const py = (y + 0.5) / 3;
      let value = sharp(x, y);
      if (px >= view.x && px < view.x + view.width && py >= view.y && py < view.y + view.height) {
        const at = vertical ? (py - view.y) / view.height : (px - view.x) / view.width;
        const sigma = sigmaAt(at) * 3;
        const across = vertical ? x + 0.5 - 585 : y + 0.5 - 900;
        // Which side is white flips at the other edge of the backdrop.
        const flipped = vertical ? y >= 900 : x >= 585;
        const step = sigma < 1e-3 ? (across < 0 ? 0 : 1) : cdf(across / sigma);
        value = 20 + 215 * (flipped ? 1 - step : step);
      }
      const i = (y * image.width + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = Math.round(value);
    }
  }
  return image;
}

test('the blur along a fade that runs down the screen is read off the vertical edge', () => {
  const view = { x: 15, y: 20, width: 360, height: 260, direction: 'blurredTopClearBottom' };
  const sigmaAt = (at) => 40 * (1 - at) ** 3;
  const spec = { id: 'top', backdrop: 'edges', scheme: 'light', progressive: [view] };
  const readings = progressiveSigma(scene(view, true, sigmaAt), spec, view);
  assert.equal(readings.length, 19);
  for (const reading of readings) {
    const expected = sigmaAt(reading.at);
    assert.ok(Math.abs(reading.sigma - expected) < Math.max(0.04 * expected, 0.12), `at ${reading.at}: ${reading.sigma} pt, not ${expected}`);
    assert.ok(Math.abs(reading.pt - (20 + reading.at * 260)) < 0.01);
  }
});

test('the blur along a fade that runs across the screen is read off the horizontal edge', () => {
  const view = { x: 15, y: 40, width: 170, height: 520, direction: 'blurredLeftToClearRight' };
  const sigmaAt = (at) => 30 * (1 - at) ** 2;
  const spec = { id: 'left', backdrop: 'edges', scheme: 'light', progressive: [view] };
  const readings = progressiveSigma(scene(view, false, sigmaAt), spec, view);
  for (const reading of readings) {
    const expected = sigmaAt(reading.at);
    assert.ok(Math.abs(reading.sigma - expected) < Math.max(0.04 * expected, 0.12), `at ${reading.at}: ${reading.sigma} pt, not ${expected}`);
  }
});

test('a scene without a known edge gives no reading', () => {
  const view = { x: 0, y: 0, width: 390, height: 180 };
  assert.equal(progressiveSigma(createImage(1170, 1800), { id: 'photo', backdrop: 'photo', scheme: 'light', progressive: [view] }, view), null);
  // An edge outside the view cannot be read either.
  const aside = { x: 210, y: 20, width: 160, height: 200 };
  assert.equal(progressiveSigma(createImage(1170, 1800), { id: 'aside', backdrop: 'edges', scheme: 'light', progressive: [aside] }, aside), null);
});

test('a scene can say where its own backdrop has an edge', () => {
  const view = { x: 15, y: 20, width: 360, height: 260 };
  const spec = { id: 'own', backdrop: { uri: 'http://localhost/x.png' }, scheme: 'light', edges: { vertical: 195 }, progressive: [view] };
  const readings = progressiveSigma(scene(view, true, () => 6), spec, view);
  assert.ok(readings.every((reading) => Math.abs(reading.sigma - 6) < 0.2));
});
