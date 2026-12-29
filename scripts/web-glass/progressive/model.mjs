// A numeric model of stacked, masked backdrop-filter layers over the lab's
// edge target, to try a layer design without a browser. The target does not
// change along the fade, so every row of the result is a mix of the same edge
// at different blurs. The model keeps, for each row, how much of it went
// through each set of layers.
//
// The engines differ in three ways, all measured with the `validate` and
// `compound` sets and the probes named in README.md:
//   compound,  Chrome and Firefox blur a little more than the root of the sum
//   carry      of squares when a blur sits over an already blurred backdrop:
//              sigma^2 = (1 + carry) * before^2 + r^2 + compound * before * r.
//   maskPower  Firefox applies the mask of a backdrop-filter layer twice, so
//              the blurred share is about the mask alpha squared.
//   maxRadius  Firefox draws no blur past 100 device px of sigma.
//   drawn      The sigma a blur() draws over the sigma asked for.
//   dips       Chrome draws 5 to 11% less blur than asked from a power of two
//              of device px up to 1.125 times it.
//   edge       Past the border of the view, Chrome and Firefox mirror the
//              backdrop and Safari reads nothing.
// `firefox` is Firefox on its GPU renderer, which is what a window uses.
// Headless Firefox renders in software and differs: it compounds as the root
// of the sum of squares and repeats the border row (`firefoxSoftware`).
import { blurredStep, fitEdge } from './sigma.mjs';

export const ENGINES = {
  chrome: {
    compound: 0.09,
    carry: 0.018,
    maskPower: 1,
    maxRadius: Infinity,
    drawn: 1.006,
    dips: true,
    edge: 'mirror',
  },
  safari: {
    compound: 0,
    carry: 0,
    maskPower: 1,
    maxRadius: Infinity,
    drawn: 0.987,
    dips: false,
    edge: 'renormalize',
  },
  firefox: {
    compound: 0.09,
    carry: 0.018,
    maskPower: 2.07,
    maxRadius: 100,
    drawn: 1.006,
    dips: false,
    edge: 'mirror',
  },
  firefoxSoftware: {
    compound: 0,
    carry: 0,
    maskPower: 2,
    maxRadius: 100,
    drawn: 1,
    dips: false,
    edge: 'clamp',
  },
};

/** The sigma Chrome draws for a blur of `radius` device px: about 2^k inside (2^k, 1.125 * 2^k). */
function dipped(radius) {
  if (!(radius > 8)) return radius;
  const base = 2 ** Math.floor(Math.log2(radius));
  return radius > base * 1.003 && radius < base * 1.125 ? base * 0.98 : radius;
}

/** The alpha of a mask given as [[position, alpha], ...] at `position`, positions 0 to 1 from the top. */
export function maskAlpha(stops, position) {
  if (position <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [a0, v0] = stops[i - 1];
    const [a1, v1] = stops[i];
    if (position <= a1)
      return a1 > a0 ? v0 + ((v1 - v0) * (position - a0)) / (a1 - a0) : v1;
  }
  return stops[stops.length - 1][1];
}

/** `weights` blurred along the fade by a Gaussian of `sigma` rows, with what the engine reads past both ends. */
function blurRows(weights, sigma, edge) {
  const n = weights.length;
  if (sigma < 0.05) return weights.slice();
  const reach = Math.ceil(sigma * 3.5);
  const kernel = new Float64Array(reach + 1);
  for (let k = 0; k <= reach; k++)
    kernel[k] = Math.exp((-k * k) / (2 * sigma * sigma));
  const out = new Float64Array(n);
  // The value at row i, and whether the engine reads anything there.
  const at = (i) => {
    if (i >= 0 && i < n) return [weights[i], 1];
    if (edge === 'renormalize') return [0, 0];
    if (edge === 'clamp') return [weights[i < 0 ? 0 : n - 1], 1];
    let j = i;
    while (j < 0 || j >= n) j = j < 0 ? -j - 1 : 2 * n - j - 1;
    return [weights[j], 1];
  };
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let total = 0;
    for (let k = -reach; k <= reach; k++) {
      const [value, read] = at(i + k);
      sum += kernel[Math.abs(k)] * value;
      total += kernel[Math.abs(k)] * read;
    }
    out[i] = sum / total;
  }
  return out;
}

/**
 * Draws `layers` ({ radius, repeat, stops }, in paint order) over a view `length` px
 * long and returns, for each row, the parts it is made of: [{ sigma, weight }].
 * `rowStep` is the row height in px. `devicePixelRatio` only matters to an
 * engine with a `maxRadius`.
 */
export function simulate(
  layers,
  length,
  engine = ENGINES.safari,
  { rowStep = 1, devicePixelRatio = 1 } = {}
) {
  const rows = Math.max(1, Math.round(length / rowStep));
  let parts = [{ sigma: 0, weights: new Float64Array(rows).fill(1) }];
  for (const layer of layers) {
    // The blur() functions of the layer run one after the other, each over what the one before drew.
    let each =
      Math.min(layer.radius, engine.maxRadius / devicePixelRatio) *
      engine.drawn;
    if (engine.dips) each = dipped(each * devicePixelRatio) / devicePixelRatio;
    const through = (sigma) => {
      let out = sigma;
      for (let i = 0; i < (layer.repeat ?? 1); i++) {
        out = Math.sqrt(
          (1 + engine.carry) * out ** 2 +
            each ** 2 +
            engine.compound * out * each
        );
      }
      return out;
    };
    // The layer blurs along the fade by as much as its chain blurs a sharp backdrop.
    const radius = through(0);
    const alpha = new Float64Array(rows);
    for (let i = 0; i < rows; i++) {
      alpha[i] = maskAlpha(layer.stops, (i + 0.5) / rows) ** engine.maskPower;
    }
    const next = [];
    for (const part of parts) {
      const blurred = blurRows(part.weights, radius / rowStep, engine.edge);
      const kept = new Float64Array(rows);
      let blurredMax = 0;
      let keptMax = 0;
      for (let i = 0; i < rows; i++) {
        blurred[i] *= alpha[i];
        kept[i] = part.weights[i] * (1 - alpha[i]);
        blurredMax = Math.max(blurredMax, blurred[i]);
        keptMax = Math.max(keptMax, kept[i]);
      }
      if (keptMax > 1e-5) next.push({ sigma: part.sigma, weights: kept });
      if (blurredMax > 1e-5) {
        next.push({ sigma: through(part.sigma), weights: blurred });
      }
    }
    parts = next;
  }
  return Array.from({ length: rows }, (_, i) =>
    parts
      .filter((part) => part.weights[i] > 1e-6)
      .map((part) => ({ sigma: part.sigma, weight: part.weights[i] }))
  );
}

/**
 * The sigma the lab would recover from the model at `count` lines along the
 * fade, with the same fit as a screenshot gets. `across` is the width of the
 * view across the fade.
 */
export function modelSigma(
  layers,
  length,
  engine,
  { count = 81, across = 1920, ...options } = {}
) {
  const parts = simulate(layers, length, engine, options);
  const out = [];
  for (let k = 0; k < count; k++) {
    const position = (k + 0.5) / count;
    const row =
      parts[Math.min(parts.length - 1, Math.floor(position * parts.length))];
    const widest = Math.max(1, ...row.map((part) => part.sigma));
    const half = Math.min(across / 2 - 2, Math.max(12, 5 * widest));
    const step = Math.max(0.25, half / 200);
    const xs = [];
    const vs = [];
    for (let x = -half; x <= half; x += step) {
      let value = 0;
      for (const part of row) {
        value +=
          part.weight *
          (part.sigma > 0.01
            ? blurredStep(x, part.sigma)
            : x < 0
              ? 0
              : x > 0
                ? 1
                : 0.5);
      }
      xs.push(x);
      vs.push(value);
    }
    out.push({
      position,
      ...fitEdge(xs, vs, across / 2 - 2, { centred: true }),
    });
  }
  return out;
}
