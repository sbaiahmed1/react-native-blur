// Recovers how strongly a progressive blur blurs at each point of its fade,
// from a capture of it over a backdrop with a sharp black and white edge. A
// Gaussian blur turns a step into an error function, whose width is the
// blur's sigma.
import { EDGES_BACKDROP, SCALE } from './scenes.mjs';

/** The error function, to 1.5e-7 (Abramowitz and Stegun 7.1.26). */
export function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - poly * Math.exp(-ax * ax));
}

const step = (x, centre, sigma) => (sigma < 1e-6 ? (x < centre ? 0 : x > centre ? 1 : 0.5) : 0.5 * (1 + erf((x - centre) / (sigma * Math.SQRT2))));

/** The least-squares `lo + (hi - lo) * step` for a given centre and sigma, and its squared error. */
function levels(profile, centre, sigma) {
  const n = profile.length;
  let sb = 0;
  let sbb = 0;
  let sv = 0;
  let sbv = 0;
  for (let i = 0; i < n; i++) {
    const b = step(i + 0.5, centre, sigma);
    sb += b;
    sbb += b * b;
    sv += profile[i];
    sbv += b * profile[i];
  }
  const det = n * sbb - sb * sb;
  // A ramp that never flattens: the basis is all but a constant.
  if (Math.abs(det) < 1e-9) return { lo: sv / n, hi: sv / n, error: Infinity };
  const d = (n * sbv - sb * sv) / det;
  const lo = (sv - d * sb) / n;
  let error = 0;
  for (let i = 0; i < n; i++) {
    const r = profile[i] - lo - d * step(i + 0.5, centre, sigma);
    error += r * r;
  }
  return { lo, hi: lo + d, error };
}

function minimise(fn, a, b, iterations = 40) {
  const ratio = (Math.sqrt(5) - 1) / 2;
  let c = b - ratio * (b - a);
  let d = a + ratio * (b - a);
  let fc = fn(c);
  let fd = fn(d);
  for (let i = 0; i < iterations; i++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - ratio * (b - a);
      fc = fn(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + ratio * (b - a);
      fd = fn(d);
    }
  }
  return (a + b) / 2;
}

/**
 * Fits a blurred step to `profile`, samples taken across an edge at one
 * sample per px (sample i is at i + 0.5). `centre` is where the edge is, in
 * px from the first sample, and may move by `shift` px. The fit has four free
 * values: the levels on both sides (a tint over the blur changes them), the
 * centre and sigma.
 *
 * Returns { sigma, centre, lo, hi, rms, truncated } in px and sample units, or
 * null when the profile shows no edge. `truncated` says the profile does not
 * reach the flat part on both sides (less than 2.75 sigma each way), so the
 * levels and with them sigma are poorly pinned. Such a sigma reads low: about
 * a tenth at 2.4 sigma each way, in captures of iOS at known blur amounts.
 */
export function fitEdge(profile, centre, { shift = 6, minContrast = 6 } = {}) {
  const n = profile.length;
  let min = Infinity;
  let max = -Infinity;
  for (const value of profile) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (max - min < minContrast) return null;
  // The levels may not leave what a pixel can hold, which is what bounds
  // sigma when the profile is only the middle of a very wide step.
  const cost = (c, sigma) => {
    const fit = levels(profile, c, sigma);
    const low = Math.min(fit.lo, fit.hi);
    const high = Math.max(fit.lo, fit.hi);
    if (low < -1 || high > 256) return Infinity;
    return fit.error;
  };
  let c = centre;
  let sigma = 1;
  const limit = Math.log(8 * n);
  const floor = Math.log(0.02);
  for (let round = 0; round < 3; round++) {
    // A coarse scan first: the error has more than one valley in log sigma.
    let best = Infinity;
    let bestLog = 0;
    for (let k = 0; k <= 60; k++) {
      const logSigma = floor + ((limit - floor) * k) / 60;
      const e = cost(c, Math.exp(logSigma));
      if (e < best) {
        best = e;
        bestLog = logSigma;
      }
    }
    const span = (limit - floor) / 60;
    sigma = Math.exp(minimise((value) => cost(c, Math.exp(value)), bestLog - span, bestLog + span));
    if (shift > 0) c = minimise((value) => cost(value, sigma), centre - shift, centre + shift);
  }
  const fit = levels(profile, c, sigma);
  if (!Number.isFinite(fit.error)) return null;
  const reach = Math.min(c, n - c);
  return {
    sigma,
    centre: c,
    lo: fit.lo,
    hi: fit.hi,
    rms: Math.sqrt(fit.error / n),
    truncated: 2.75 * sigma > reach,
  };
}

const VERTICAL_FADES = ['blurredTopClearBottom', 'blurredBottomClearTop', 'blurredCenterClearTopAndBottom', 'blurredTopAndBottomClearCenter'];

/** The mean of R, G and B at a pixel: blurs run on the encoded values, so that is where a step stays an error function. */
const grey = (image, x, y) => {
  const i = (y * image.width + x) * 4;
  return (image.data[i] + image.data[i + 1] + image.data[i + 2]) / 3;
};

/**
 * The blur of one progressive view of `spec` along its fade, read from a
 * 1170x1800 capture. Returns null when the scene's backdrop has no edge that
 * crosses the view the right way, or a list of
 * { at, pt, sigma, rms, truncated, lo, hi }: `at` runs 0 to 1 along the
 * fade axis from the view's top (or left) edge, `pt` is that position in the
 * scene, `sigma` is in pt, and `lo` and `hi` are the levels (0 to 255) the
 * view's tint leaves of the backdrop's black and white. `sigma` is null where
 * no edge shows.
 */
export function progressiveSigma(image, spec, view, steps = 19) {
  const edges = spec.edges ?? (spec.backdrop === 'edges' ? EDGES_BACKDROP : null);
  if (!edges) return null;
  const vertical = VERTICAL_FADES.includes(view.direction ?? 'blurredTopClearBottom');
  // A fade that runs down the screen is read off the edge that runs down the
  // screen too: every row crosses it, each with its own blur.
  const edge = vertical ? edges.vertical : edges.horizontal;
  const [alongStart, alongSize, acrossStart, acrossSize] = vertical
    ? [view.y, view.height, view.x, view.width]
    : [view.x, view.width, view.y, view.height];
  if (edge === undefined || edge <= acrossStart + 8 || edge >= acrossStart + acrossSize - 8) return null;
  // Stay 2 pt inside the view, where its own outline is.
  const from = Math.round((acrossStart + 2) * SCALE);
  const to = Math.round((acrossStart + acrossSize - 2) * SCALE);
  const centre = edge * SCALE - from;
  const out = [];
  for (let k = 1; k <= steps; k++) {
    const at = k / (steps + 1);
    const pt = alongStart + at * alongSize;
    const line = Math.min(Math.max(Math.round(pt * SCALE), 0), (vertical ? image.height : image.width) - 1);
    const profile = new Float64Array(to - from);
    // Three px along the fade, to steady the profile without mixing blurs.
    for (let offset = -1; offset <= 1; offset++) {
      const l = Math.min(Math.max(line + offset, 0), (vertical ? image.height : image.width) - 1);
      for (let i = 0; i < profile.length; i++) {
        profile[i] += (vertical ? grey(image, from + i, l) : grey(image, l, from + i)) / 3;
      }
    }
    const fit = fitEdge(profile, centre);
    out.push(
      fit
        ? {
            at: Number(at.toFixed(3)),
            pt: Number(pt.toFixed(2)),
            sigma: Number((fit.sigma / SCALE).toFixed(3)),
            rms: Number(fit.rms.toFixed(2)),
            truncated: fit.truncated,
            lo: Number(Math.min(fit.lo, fit.hi).toFixed(1)),
            hi: Number(Math.max(fit.lo, fit.hi).toFixed(1)),
          }
        : { at: Number(at.toFixed(3)), pt: Number(pt.toFixed(2)), sigma: null, rms: null, truncated: false, lo: null, hi: null }
    );
  }
  return out;
}
