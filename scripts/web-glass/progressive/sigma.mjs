// Recovers the blur sigma along a ProgressiveBlurView from a screenshot of the
// lab page. A Gaussian blur turns the edge of the target into an error
// function across the edge, so each line across the fade gives one sigma.
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { BITS, ENGINES_FOUND, MARGIN, bitCentre, sceneSize } from './scene.mjs';

export function readPng(file) {
  return PNG.sync.read(fs.readFileSync(file));
}

// Loose enough for a Display P3 screenshot of sRGB primaries.
const MARKERS = {
  magenta: (r, g, b) => r > 170 && b > 170 && g < 120,
  cyan: (r, g, b) => g > 170 && b > 170 && r < 150,
  yellow: (r, g, b) => r > 170 && g > 170 && b < 150,
  green: (r, g, b) => g > 170 && r < 150 && b < 150,
};

const median = (values) => {
  const sorted = Float64Array.from(values).sort();
  return sorted[sorted.length >> 1];
};

/** The centre of each corner marker in image px, or undefined when one is missing. */
function findMarkers(image) {
  const hits = {
    magenta: [[], []],
    cyan: [[], []],
    yellow: [[], []],
    green: [[], []],
  };
  const { width, height, data } = image;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      for (const name in MARKERS) {
        if (MARKERS[name](r, g, b)) {
          hits[name][0].push(x);
          hits[name][1].push(y);
        }
      }
    }
  }
  const centres = {};
  for (const name in hits) {
    const [xs, ys] = hits[name];
    if (xs.length < 4) return undefined;
    // Keep the pixels around the densest spot, so a stray match elsewhere on the screen does not move the centre.
    const mx = median(xs);
    const my = median(ys);
    const reach = Math.sqrt(xs.length) * 1.5 + 2;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let k = 0; k < xs.length; k++) {
      if (Math.abs(xs[k] - mx) <= reach && Math.abs(ys[k] - my) <= reach) {
        sx += xs[k] + 0.5;
        sy += ys[k] + 0.5;
        n++;
      }
    }
    centres[name] = [sx / n, sy / n];
  }
  return centres;
}

/**
 * Finds the stage in a screenshot. Returns the image px per CSS px, a function
 * from stage CSS px to image px, and the scene id and the engine the library
 * found, both read from the bit markers.
 */
export function locateStage(image, scene) {
  const centres = findMarkers(image);
  if (!centres) return undefined;
  const { width, height } = sceneSize(scene);
  const half = MARGIN / 2;
  const dx = width + MARGIN;
  const dy = height + MARGIN;
  const kx = (centres.cyan[0] - centres.magenta[0]) / dx;
  const ky = (centres.yellow[1] - centres.magenta[1]) / dy;
  const kx2 = (centres.green[0] - centres.yellow[0]) / dx;
  const ky2 = (centres.green[1] - centres.cyan[1]) / dy;
  const scale = (kx + ky + kx2 + ky2) / 4;
  const spread = Math.max(kx, ky, kx2, ky2) - Math.min(kx, ky, kx2, ky2);
  if (!(scale > 0) || spread / scale > 0.01) return undefined;
  // The stage origin as each marker sees it, averaged.
  const ox =
    (centres.magenta[0] -
      half * scale +
      centres.yellow[0] -
      half * scale +
      centres.cyan[0] -
      (half + dx) * scale +
      centres.green[0] -
      (half + dx) * scale) /
    4;
  const oy =
    (centres.magenta[1] -
      half * scale +
      centres.cyan[1] -
      half * scale +
      centres.yellow[1] -
      (half + dy) * scale +
      centres.green[1] -
      (half + dy) * scale) /
    4;
  const toImage = (x, y) => [ox + x * scale, oy + y * scale];
  let code = 0;
  for (let bit = 0; bit < BITS + 2; bit++) {
    const [x, y] = toImage(bitCentre(bit), half);
    const i = (Math.floor(y) * image.width + Math.floor(x)) * 4;
    const blue = image.data[i + 2] > 170 && image.data[i] < 120;
    const red = image.data[i] > 170 && image.data[i + 2] < 120;
    if (!blue && !red) return undefined;
    if (blue) code |= 1 << bit;
  }
  const id = code & ((1 << BITS) - 1);
  return { scale, spread, toImage, id, engine: ENGINES_FOUND[code >> BITS] };
}

// Abramowitz and Stegun 7.1.26, absolute error below 1.5e-7.
function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
    t;
  return sign * (1 - poly * Math.exp(-ax * ax));
}

/** A step blurred by a Gaussian of `sigma`, 0 far left and 1 far right. */
export const blurredStep = (x, sigma) =>
  0.5 * (1 + erf(x / (sigma * Math.SQRT2)));

/** The squared error of the best `a + b * blurredStep(x - x0, sigma)`, and its a and b. */
function linearFit(xs, vs, x0, sigma) {
  let n = 0;
  let sp = 0;
  let spp = 0;
  let sv = 0;
  let svp = 0;
  let svv = 0;
  for (let k = 0; k < xs.length; k++) {
    const p = blurredStep(xs[k] - x0, sigma);
    const v = vs[k];
    n++;
    sp += p;
    spp += p * p;
    sv += v;
    svp += v * p;
    svv += v * v;
  }
  const det = n * spp - sp * sp;
  if (Math.abs(det) < 1e-9) return { error: Infinity, a: 0, b: 0 };
  const b = (n * svp - sp * sv) / det;
  const a = (sv - b * sp) / n;
  const error =
    svv - 2 * a * sv - 2 * b * svp + n * a * a + 2 * a * b * sp + b * b * spp;
  return { error: Math.max(error, 0), a, b, n };
}

function goldenMin(f, lo, hi, iterations) {
  const ratio = (Math.sqrt(5) - 1) / 2;
  let a = lo;
  let b = hi;
  let c = b - ratio * (b - a);
  let d = a + ratio * (b - a);
  let fc = f(c);
  let fd = f(d);
  for (let i = 0; i < iterations; i++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - ratio * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + ratio * (b - a);
      fd = f(d);
    }
  }
  return (a + b) / 2;
}

/**
 * Fits `a + b * blurredStep(x - x0, sigma)` to a profile across the edge.
 * `xs` are in CSS px from where the edge should be. The fit runs over a window
 * of 3.5 sigma each side, or `maxHalf` when the profile is narrower than that.
 * Returns sigma, x0, the two levels, and `rms`: the misfit as a fraction of the
 * step, which tells a Gaussian edge from a mix of a sharp and a soft one.
 * `centred` keeps x0 at 0, for a profile known to be centred.
 */
export function fitEdge(xs, vs, maxHalf, { centred = false } = {}) {
  let half = maxHalf;
  let result;
  for (let pass = 0; pass < 3; pass++) {
    const wx = [];
    const wv = [];
    const stride = Math.max(1, Math.floor((2 * half) / (xs[1] - xs[0]) / 320));
    for (let k = 0; k < xs.length; k += stride) {
      if (Math.abs(xs[k]) <= half) {
        wx.push(xs[k]);
        wv.push(vs[k]);
      }
    }
    // A mix of a sharp and a soft edge has two best fits, so look over the
    // whole range before closing in on the better one.
    const top = Math.log(Math.max(half, 1) * 2);
    const bottom = Math.log(0.05);
    const sigmaFor = (x0) => {
      let best = bottom;
      let bestError = Infinity;
      const steps = 24;
      for (let k = 0; k <= steps; k++) {
        const s = bottom + ((top - bottom) * k) / steps;
        const { error } = linearFit(wx, wv, x0, Math.exp(s));
        if (error < bestError) [best, bestError] = [s, error];
      }
      const width = (top - bottom) / steps;
      const logSigma = goldenMin(
        (s) => linearFit(wx, wv, x0, Math.exp(s)).error,
        Math.max(bottom, best - width),
        Math.min(top, best + width),
        22
      );
      return Math.exp(logSigma);
    };
    const reach = result ? Math.min(2, 0.5 + result.sigma * 0.25) : 2;
    const centre = result ? result.x0 : 0;
    const x0 = centred
      ? 0
      : goldenMin(
          (c) => linearFit(wx, wv, c, sigmaFor(c)).error,
          centre - reach,
          centre + reach,
          18
        );
    const sigma = sigmaFor(x0);
    const fit = linearFit(wx, wv, x0, sigma);
    result = {
      sigma,
      x0,
      lo: fit.a,
      hi: fit.a + fit.b,
      rms: Math.sqrt(fit.error / fit.n) / Math.abs(fit.b),
      clipped: 3.5 * sigma > maxHalf,
    };
    half = Math.min(maxHalf, Math.max(8, 3.5 * sigma));
  }
  return result;
}

/**
 * The sigma of an edge wider than its view, which fitEdge cannot read: the
 * two levels are held at `lo` and `hi`, and the profile is that of a blur that
 * leaves what is past the borders of the view out, as iOS and Safari do. `xs`
 * are in px from the edge, and the view reaches `half` each side of it.
 * Returns the sigma and the misfit as a share of the step.
 */
export function fitWideEdge(xs, vs, half, lo, hi) {
  const cumulative = (z) => blurredStep(z, 1);
  const errorOf = (sigma) => {
    let error = 0;
    for (let k = 0; k < xs.length; k++) {
      const x = xs[k];
      const inside =
        cumulative((half - x) / sigma) - cumulative((-half - x) / sigma);
      const light = cumulative((half - x) / sigma) - cumulative(-x / sigma);
      const gap = vs[k] - (lo + ((hi - lo) * light) / inside);
      error += gap * gap;
    }
    return error;
  };
  const bottom = Math.log(2);
  const top = Math.log(8 * half);
  let best = bottom;
  let bestError = Infinity;
  for (let k = 0; k <= 60; k++) {
    const s = bottom + ((top - bottom) * k) / 60;
    const error = errorOf(Math.exp(s));
    if (error < bestError) [best, bestError] = [s, error];
  }
  const width = (top - bottom) / 60;
  const sigma = Math.exp(
    goldenMin((s) => errorOf(Math.exp(s)), best - width, best + width, 22)
  );
  return {
    sigma,
    rms: Math.sqrt(errorOf(sigma) / xs.length) / Math.abs(hi - lo),
  };
}

/** The mean of the three colour channels along one line across the fade. */
function profileAt(image, located, scene, along) {
  const { horizontal, width, height } = sceneSize(scene);
  const { scale, toImage } = located;
  const acrossLength = horizontal ? height : width;
  // The line is one CSS px thick, or one image px when that is thicker.
  const thickness = Math.max(1, scale);
  const [ox, oy] = toImage(MARGIN, MARGIN);
  const centre = (horizontal ? ox : oy) + along * scale;
  const from = centre - thickness / 2;
  const to = centre + thickness / 2;
  const acrossOrigin = horizontal ? oy : ox;
  const first = Math.ceil(acrossOrigin + 1 * scale);
  const last = Math.floor(acrossOrigin + (acrossLength - 1) * scale) - 1;
  const xs = [];
  const vs = [];
  for (let c = first; c <= last; c++) {
    let sum = 0;
    let weight = 0;
    for (let a = Math.floor(from); a < to; a++) {
      const w = Math.min(a + 1, to) - Math.max(a, from);
      if (w <= 0) continue;
      const i = horizontal
        ? (c * image.width + a) * 4
        : (a * image.width + c) * 4;
      sum += w * (image.data[i] + image.data[i + 1] + image.data[i + 2]);
      weight += w;
    }
    xs.push((c + 0.5 - acrossOrigin) / scale - acrossLength / 2);
    vs.push(sum / weight / 3);
  }
  return { xs, vs };
}

/**
 * The sigma at `count` lines along the fade of a screenshot of `scene`. Each
 * row has `position` (0 at the top or left of the view, 1 at the other side)
 * and the fit of fitEdge, in CSS px.
 */
export function recoverSigma(
  image,
  scene,
  { count = 81, located = locateStage(image, scene) } = {}
) {
  if (!located) throw new Error('the stage markers are not in the screenshot');
  const { horizontal, width, height } = sceneSize(scene);
  const alongLength = horizontal ? width : height;
  const acrossLength = horizontal ? height : width;
  const rows = [];
  for (let k = 0; k < count; k++) {
    // Half a step in from each end, so no line sits on the border of the view.
    const position = (k + 0.5) / count;
    const { xs, vs } = profileAt(image, located, scene, position * alongLength);
    rows.push({ position, ...fitEdge(xs, vs, acrossLength / 2 - 2) });
  }
  return rows;
}
