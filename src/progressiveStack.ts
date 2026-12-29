import type {
  ProgressiveBlurDirection,
  ProgressiveBlurFadeCurve,
} from './ReactNativeProgressiveBlurViewNativeComponent';

/**
 * The web progressive blur as numbers: the blur iOS draws at each point of a
 * ProgressiveBlurView, and the stack of masked backdrop-filter layers that
 * draws the same on the web. Nothing here touches the DOM, so the lab in
 * scripts/web-glass/progressive runs it in Node against screenshots.
 */

/**
 * Gaussian sigma in px at the plateau per unit of `blurAmount`. Native
 * captures of iOS 27.3 read 1.91 pt at amounts 10 to 80, with the edge fit of
 * scripts/web-glass/progressive/sigma.mjs, in every row up to 110 pt of sigma.
 * The Swift source sets no cap on the radius, so the web has none either.
 */
export const PROGRESSIVE_SIGMA_PER_AMOUNT = 1.91;

/** The sigma of each level of the stack over the level under it. */
export const PROGRESSIVE_LEVEL_RATIO = 2;

/** The levels stop halving at or under this sigma in px. */
export const PROGRESSIVE_HALVING_FLOOR = 6.4;

/**
 * The sigma in px of the weakest level, under the last halved one. It mixes
 * with the sharp backdrop, so it is small enough for that mix not to show.
 */
export const PROGRESSIVE_FLOOR_SIGMA = 1.4;

/** More layers than this are not drawn. */
export const PROGRESSIVE_MAX_LAYERS = 12;

/**
 * The most blur() functions one layer chains. Firefox draws no more than 100
 * device px of sigma for one function, and a chain of them in one
 * backdrop-filter compounds past that.
 */
export const PROGRESSIVE_MAX_CHAIN = 8;

/** The browser engine, for the three ways the engines draw stacked backdrop-filters differently. */
export type ProgressiveEngine = 'blink' | 'webkit' | 'gecko';

/** What a blur reads past the border of its element: the backdrop mirrored, its border row repeated, or nothing. */
type EdgeMode = 'mirror' | 'clamp' | 'renormalize';

interface EngineTraits {
  /**
   * How much more than the root of the sum of squares a blur draws over an
   * already blurred backdrop:
   * sigma^2 = (1 + carry) * under^2 + r^2 + compound * under * r.
   */
  readonly compound: number;
  readonly carry: number;
  /** The blurred share of a layer is its mask alpha raised to this power. */
  readonly maskPower: number;
  /** The largest sigma one blur() function draws, in device px. */
  readonly maxDeviceRadius: number;
  /** The sigma a blur() draws over the sigma it is given. */
  readonly drawn: number;
  /** True when a blur() of a little over a power of two in device px draws a weaker blur than asked. */
  readonly dipsAbovePowersOfTwo: boolean;
  readonly edge: EdgeMode;
}

// Measured in Chrome 159, Safari 27.3 (iOS simulator) and Firefox 162, on its
// GPU renderer, with scripts/web-glass/progressive (its README has each number).
//  - Chrome and Firefox compound stacked blurs a little past the root of the
//    sum of squares and mirror the backdrop at the border of the element.
//  - Chrome draws 5 to 11% less blur than asked from a power of two of device
//    px up to 1.125 times it (16 to 18, 32 to 36, and so on).
//  - Firefox applies the mask of a backdrop-filter element twice, and one
//    blur() function stops at 100 device px. Functions chained in one
//    backdrop-filter compound as stacked layers do.
//  - Safari draws about 1.3% less blur than asked, and leaves what is past the
//    border out of the blur. It draws no blur at all for a backdrop-filter of
//    two blur() functions, so only Firefox gets a chain.
const ENGINE_TRAITS: Record<ProgressiveEngine, EngineTraits> = {
  blink: {
    compound: 0.09,
    carry: 0.018,
    maskPower: 1,
    maxDeviceRadius: Infinity,
    drawn: 1.006,
    dipsAbovePowersOfTwo: true,
    edge: 'mirror',
  },
  webkit: {
    compound: 0,
    carry: 0,
    maskPower: 1,
    maxDeviceRadius: Infinity,
    drawn: 0.987,
    dipsAbovePowersOfTwo: false,
    edge: 'renormalize',
  },
  gecko: {
    compound: 0.09,
    carry: 0.018,
    maskPower: 2.07,
    maxDeviceRadius: 98,
    drawn: 1.006,
    dipsAbovePowersOfTwo: false,
    edge: 'mirror',
  },
};

/** The most a mask may miss its samples by when stops are left out, as an alpha. */
const STOP_TOLERANCE = 0.004;

/** A layer shows nowhere its share is under this, about one step of an 8-bit mask. */
const MIN_SHARE = STOP_TOLERANCE;

/** The end of the range over a power of two in which Chrome draws a weaker blur, with a margin. */
const DIP_END = 1.14;

/** `radius` in device px, moved past the range in which the engine draws less than asked. */
function pastDip(radius: number): number {
  if (!(radius > 8)) return radius;
  const base = 2 ** Math.floor(Math.log2(radius));
  return radius > base * 1.003 && radius < base * DIP_END
    ? base * DIP_END
    : radius;
}

/** A stop of a mask along the view: position 0 at the top or left and 1 at the other side, and the alpha there. */
export type MaskStop = readonly [position: number, alpha: number];

/**
 * One layer of the stack: its backdrop-filter is `repeat` blur() functions of
 * `radius` px each, and `stops` is its mask.
 */
export interface ProgressiveStackLayer {
  radius: number;
  repeat: number;
  stops: MaskStop[];
}

export interface ProgressiveStackOptions {
  /**
   * The length of the view along the fade in px. A layer blurs along the fade
   * too, which mixes the rows of the layers under it over a distance set by
   * its radius in px. With the length, the stack makes up for that. Without
   * it, the stack is right for a view much longer than its blur.
   */
  length?: number;
  engine?: ProgressiveEngine;
  devicePixelRatio?: number;
  /** The most layers to draw, PROGRESSIVE_MAX_LAYERS when left out. */
  maxLayers?: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/**
 * The blur strength at `t` along a fade, from 0 at the clear edge to 1 at the
 * fully blurred part. 'easeIn' is t^3, the curve of the iOS blur mask.
 * 'smooth' is t^2 (3 - 2t): flat at both ends and 0.5 in the middle.
 */
export function fadeAlpha(curve: ProgressiveBlurFadeCurve, t: number): number {
  return curve === 'smooth' ? t * t * (3 - 2 * t) : t * t * t;
}

/** True when the fade of `direction` runs along x. */
export const isHorizontalDirection = (
  direction: ProgressiveBlurDirection
): boolean =>
  direction === 'blurredLeftToClearRight' ||
  direction === 'blurredRightToClearLeft';

/**
 * The mask iOS gives its variable blur filter, which scales the blur radius:
 * the stops of the gradients that VariableBlurView.swift draws. iOS joins them
 * with straight lines: 13 stops across the fade of an edge direction, and 9
 * across each 20% fade of the two center directions.
 */
export function progressiveMaskStops(
  direction: ProgressiveBlurDirection,
  startOffset: number,
  fadeCurve: ProgressiveBlurFadeCurve
): MaskStop[] {
  const stops: MaskStop[] = [];
  if (
    direction === 'blurredCenterClearTopAndBottom' ||
    direction === 'blurredTopAndBottomClearCenter'
  ) {
    const blurredEdges = direction === 'blurredTopAndBottomClearCenter';
    const inset = clamp(startOffset, blurredEdges ? 0 : 0.01, 0.3);
    const outer = blurredEdges ? 1 : 0;
    const steps = 8;
    stops.push([0, outer]);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      stops.push([
        inset + 0.2 * t,
        fadeAlpha(fadeCurve, blurredEdges ? 1 - t : t),
      ]);
    }
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      stops.push([
        0.8 - inset + 0.2 * t,
        fadeAlpha(fadeCurve, blurredEdges ? t : 1 - t),
      ]);
    }
    stops.push([1, outer]);
    return stops;
  }
  const offset = clamp(startOffset, 0, 1);
  const steps = 12;
  // From the blurred edge: a plateau of `offset`, then the fade to the clear edge.
  stops.push([0, 1]);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    stops.push([offset + (1 - offset) * t, fadeAlpha(fadeCurve, 1 - t)]);
  }
  const fromEnd =
    direction === 'blurredBottomClearTop' ||
    direction === 'blurredRightToClearLeft';
  return fromEnd
    ? stops.map(([at, alpha]): MaskStop => [1 - at, alpha]).reverse()
    : stops;
}

/** The alpha of `stops` at `position`, straight between two stops. */
export function maskAlphaAt(
  stops: readonly MaskStop[],
  position: number
): number {
  let alpha = stops[0]?.[1] ?? 0;
  for (let i = 1; i < stops.length; i++) {
    const [p0, a0] = stops[i - 1] as MaskStop;
    const [p1, a1] = stops[i] as MaskStop;
    if (position < p0) break;
    if (position <= p1 && p1 > p0) {
      return a0 + ((a1 - a0) * (position - p0)) / (p1 - p0);
    }
    alpha = a1;
  }
  return alpha;
}

/** The sigma in px iOS draws at `position` of a view, 0 at its top or left and 1 at the other side. */
export function progressiveSigmaAt(
  direction: ProgressiveBlurDirection,
  startOffset: number,
  blurAmount: number,
  fadeCurve: ProgressiveBlurFadeCurve,
  position: number
): number {
  if (!(blurAmount > 0)) return 0;
  return (
    PROGRESSIVE_SIGMA_PER_AMOUNT *
    blurAmount *
    maskAlphaAt(
      progressiveMaskStops(direction, startOffset, fadeCurve),
      clamp(position, 0, 1)
    )
  );
}

// The stops of every layer mask fall on evenly spaced samples along the view:
// about this many across a fade, within the two limits.
const SAMPLES_PER_FADE = 110;
const MIN_SAMPLES = 120;
const MAX_SAMPLES = 480;

/** The share of the view that one fade of `direction` covers. */
function fadeFraction(
  direction: ProgressiveBlurDirection,
  startOffset: number
): number {
  if (
    direction === 'blurredCenterClearTopAndBottom' ||
    direction === 'blurredTopAndBottomClearCenter'
  ) {
    return 0.2;
  }
  return Math.max(1 - clamp(startOffset, 0, 1), 0.05);
}

/**
 * How an edge fit reads a mix of two blurs, `under` and `over`, with the
 * share `share` of the stronger one: under + (over - under) * share^power.
 * The power is 1 for two equal blurs and grows with their ratio, because the
 * fit follows the sharper part of the edge. Fitted to the edge fit of the lab
 * for ratios up to 3.
 */
function mixPower(ratio: number, share: number): number {
  return 1 + (ratio - 1) * (0.3 + 0.48 * share * (1 - share));
}

/** The share of `over` that reads as `wanted` in a mix with `under`. */
function shareFor(under: number, over: number, wanted: number): number {
  if (wanted <= under) return 0;
  if (wanted >= over) return 1;
  const x = (wanted - under) / (over - under);
  // The weakest layer mixes with the sharp backdrop, where a fit has no meaning under a px or two.
  if (under < 0.05) return x;
  const ratio = over / under;
  let share = x;
  for (let i = 0; i < 4; i++) share = x ** (1 / mixPower(ratio, share));
  return share;
}

/** `values` blurred along the view by a Gaussian of `sigma` samples, with what the engine reads past both ends. */
function blurSamples(
  values: Float64Array,
  sigma: number,
  edge: EdgeMode
): Float64Array {
  // The first and the last sample sit on the two ends of the view.
  const n = values.length - 1;
  if (!(sigma > 0.05) || n < 1) return values.slice();
  const reach = Math.min(Math.ceil(sigma * 3.2), 4 * n);
  const kernel = new Float64Array(reach + 1);
  for (let k = 0; k <= reach; k++) {
    kernel[k] = Math.exp((-k * k) / (2 * sigma * sigma));
  }
  // The values with what lies past both ends, so the loop below has no edge to
  // test. `weights` is 0 where 'renormalize' reads nothing.
  const padded = new Float64Array(n + 1 + 2 * reach);
  const weights = new Float64Array(n + 1 + 2 * reach);
  for (let i = 0; i < padded.length; i++) {
    const at = i - reach;
    const inside = at >= 0 && at <= n;
    if (edge === 'mirror') {
      let j = at % (2 * n);
      if (j < 0) j += 2 * n;
      padded[i] = values[j <= n ? j : 2 * n - j] as number;
      weights[i] = 1;
    } else if (edge === 'clamp') {
      padded[i] = values[clamp(at, 0, n)] as number;
      weights[i] = 1;
    } else {
      padded[i] = inside ? (values[at] as number) : 0;
      weights[i] = inside ? 1 : 0;
    }
  }
  const out = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const c = i + reach;
    let sum = (kernel[0] as number) * (padded[c] as number);
    let total = kernel[0] as number;
    for (let k = 1; k <= reach; k++) {
      const weight = kernel[k] as number;
      sum += weight * ((padded[c - k] as number) + (padded[c + k] as number));
      total +=
        weight * ((weights[c - k] as number) + (weights[c + k] as number));
    }
    out[i] = sum / total;
  }
  return out;
}

/** What a blur of `radius` draws over a backdrop already blurred by `under`, with the engine's compounding. */
function blurOver(under: number, radius: number, traits: EngineTraits): number {
  // A blur much weaker than what is under it adds nothing but itself.
  const carry =
    under > 0 ? traits.carry * Math.min(1, (4 * radius) / under) : 0;
  return Math.sqrt(
    (1 + carry) * under * under +
      radius * radius +
      traits.compound * under * radius
  );
}

/** The radius that takes a backdrop already blurred by `under` to `wanted`: blurOver the other way. */
function radiusFor(
  wanted: number,
  under: number,
  traits: EngineTraits
): number {
  const rest = wanted * wanted - (1 + traits.carry) * under * under;
  if (rest <= 0) return 0;
  const b = traits.compound * under;
  return (-b + Math.sqrt(b * b + 4 * rest)) / 2;
}

/** Keeps the stops a straight line between their neighbours would miss by more than `tolerance`. */
function simplifyStops(stops: MaskStop[], tolerance: number): MaskStop[] {
  if (stops.length <= 2) return stops;
  const keep = new Array<boolean>(stops.length).fill(false);
  keep[0] = true;
  keep[stops.length - 1] = true;
  const split = (from: number, to: number) => {
    const [p0, a0] = stops[from] as MaskStop;
    const [p1, a1] = stops[to] as MaskStop;
    let worst = tolerance;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const [p, a] = stops[i] as MaskStop;
      const line = p1 > p0 ? a0 + ((a1 - a0) * (p - p0)) / (p1 - p0) : a0;
      const gap = Math.abs(a - line);
      if (gap > worst) {
        worst = gap;
        at = i;
      }
    }
    if (at < 0) return;
    keep[at] = true;
    split(from, at);
    split(at, to);
  };
  split(0, stops.length - 1);
  return stops.filter((_, i) => keep[i]);
}

/**
 * The stack of layers for a progressive blur, in paint order: the weakest
 * layer first, which reaches furthest into the fade, and the strongest last.
 * Every layer covers the fully blurred part, and the radii compound: one
 * backdrop-filter cannot vary its radius, so each level of blur is one more
 * layer over the levels under it, and its mask sets how much of it shows.
 *
 * The levels halve from the plateau sigma down to PROGRESSIVE_HALVING_FLOOR,
 * over one weakest level of PROGRESSIVE_FLOOR_SIGMA. At each sample along the
 * view, a layer's mask alpha is the share that makes an
 * edge fit read the iOS sigma there, between what the layers under it draw and
 * what the layer adds. See ProgressiveStackOptions for what `options` change.
 */
export function solveProgressiveStack(
  direction: ProgressiveBlurDirection,
  startOffset: number,
  blurAmount: number,
  fadeCurve: ProgressiveBlurFadeCurve = 'easeIn',
  options: ProgressiveStackOptions = {}
): ProgressiveStackLayer[] {
  const plateau = PROGRESSIVE_SIGMA_PER_AMOUNT * blurAmount;
  if (!(plateau > 0) || !Number.isFinite(plateau)) return [];
  const traits = ENGINE_TRAITS[options.engine ?? 'blink'];
  const ratio =
    options.devicePixelRatio && options.devicePixelRatio > 0
      ? options.devicePixelRatio
      : 1;
  const maxRadius = traits.maxDeviceRadius / ratio;
  // The sigma of `count` chained blurs of 1 px, which compound as layers do.
  const chained = (count: number): number => {
    let sigma = 0;
    for (let i = 0; i < count; i++) sigma = blurOver(sigma, 1, traits);
    return sigma;
  };
  // The fewest chained blur() functions that draw `radius`, each within the engine's limit.
  const chainFor = (radius: number): number => {
    let count = 1;
    while (
      count < PROGRESSIVE_MAX_CHAIN &&
      radius > maxRadius * chained(count)
    ) {
      count++;
    }
    return count;
  };
  // The radius the engine draws exactly, at or over the one asked for and within what a chain reaches.
  const drawable = (radius: number): number =>
    Math.min(
      traits.dipsAbovePowersOfTwo ? pastDip(radius * ratio) / ratio : radius,
      maxRadius * chained(PROGRESSIVE_MAX_CHAIN)
    );
  const length =
    options.length && options.length > 0 ? options.length : undefined;

  const mask = progressiveMaskStops(direction, startOffset, fadeCurve);
  const n = clamp(
    Math.round(SAMPLES_PER_FADE / fadeFraction(direction, startOffset)),
    MIN_SAMPLES,
    MAX_SAMPLES
  );
  const target = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) target[i] = plateau * maskAlphaAt(mask, i / n);

  const levels = [plateau];
  while ((levels[0] as number) > PROGRESSIVE_HALVING_FLOOR) {
    levels.unshift((levels[0] as number) / PROGRESSIVE_LEVEL_RATIO);
  }
  if ((levels[0] as number) > PROGRESSIVE_FLOOR_SIGMA * 1.15) {
    levels.unshift(PROGRESSIVE_FLOOR_SIGMA);
  }

  // What the layers so far draw at each sample: the sigma an edge fit reads, and the variance, which is what compounds.
  let reads: Float64Array = new Float64Array(n + 1);
  let variance: Float64Array = new Float64Array(n + 1);
  const layers: ProgressiveStackLayer[] = [];

  // What a layer whose blur() functions draw `radius` together draws where it
  // is fully shown: each function blurs what the one before drew, starting
  // from the variance under the layer, mixed along the fade.
  const over = (radius: number): Float64Array => {
    const under = length
      ? blurSamples(variance, (radius / length) * n, traits.edge)
      : variance;
    const count = chainFor(radius);
    const each = radius / chained(count);
    const out = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      let sigma = Math.sqrt(under[i] as number);
      for (let step = 0; step < count; step++) {
        sigma = blurOver(sigma, each, traits);
      }
      out[i] = sigma;
    }
    return out;
  };

  /** The most a level of `level` is short of at any sample, with `reads` drawn. */
  const shortOf = (level: number, drawnNow: Float64Array): number => {
    let short = 0;
    for (let i = 0; i <= n; i++) {
      short = Math.max(
        short,
        Math.min(target[i] as number, level) - (drawnNow[i] as number)
      );
    }
    return short;
  };

  const maxLayers = options.maxLayers ?? PROGRESSIVE_MAX_LAYERS;
  for (let k = 0; layers.length < maxLayers; k++) {
    // Past the last level, more layers make up for what the engine or the mixing along the fade left short.
    const extra = k >= levels.length;
    const level = levels[Math.min(k, levels.length - 1)] as number;
    const short = shortOf(level, reads);
    if (extra && short < 0.5) break;

    // The smallest radius that reaches the level everywhere it is wanted. The
    // rows under the layer change with the radius, so it takes a few rounds.
    let radius = 0;
    let drawn = reads;
    for (let round = 0; round < 4; round++) {
      const under = length
        ? blurSamples(variance, (radius / length) * n, traits.edge)
        : variance;
      let next = 0;
      // The sample that asks for the largest radius.
      let hardest = 0;
      for (let i = 0; i <= n; i++) {
        const wanted = Math.min(target[i] as number, level);
        if (wanted - (reads[i] as number) < 0.02) continue;
        const needed = radiusFor(wanted, Math.sqrt(under[i] as number), traits);
        if (needed > next) [next, hardest] = [needed, i];
      }
      radius = drawable(next);
      drawn = over(radius);
      // A chain draws more over a blurred backdrop than one blur of its
      // radius, so it comes down to what the hardest sample asks for.
      if (chainFor(radius) > 1) {
        const wanted = Math.min(target[hardest] as number, level);
        const base = under[hardest] as number;
        const got = drawn[hardest] as number;
        if (got > wanted && got * got > base) {
          radius = drawable(
            radius *
              Math.sqrt(
                Math.max(wanted * wanted - base, 0) / (got * got - base)
              )
          );
          drawn = over(radius);
        }
      }
      if (!length) break;
    }
    if (!(radius > 0.05)) {
      if (k >= levels.length - 1) break;
      continue;
    }

    const stops: MaskStop[] = [];
    const nextReads = new Float64Array(n + 1);
    const nextVariance = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const wanted = Math.min(target[i] as number, level);
      const under = reads[i] as number;
      const top = drawn[i] as number;
      let share = top > under ? shareFor(under, top, wanted) : 0;
      // A share too small to see ends the layer there, so no trace of it runs on to the clear edge.
      if (share < MIN_SHARE) share = 0;
      stops.push([i / n, share ** (1 / traits.maskPower)]);
      nextReads[i] =
        share >= 1 ? top : share <= 0 ? under : Math.min(wanted, top);
      nextVariance[i] =
        (1 - share) * (variance[i] as number) + share * top * top;
    }
    // An extra layer that gains little is not worth its cost: a layer blurs
    // along the fade too, and a capped one cannot hold a steep ramp.
    if (
      extra &&
      short - shortOf(level, nextReads) < Math.max(0.5, 0.1 * short)
    ) {
      break;
    }
    reads = nextReads;
    variance = nextVariance;
    const repeat = chainFor(radius);
    layers.push({
      radius: radius / chained(repeat) / traits.drawn,
      repeat,
      stops: simplifyStops(stops, STOP_TOLERANCE),
    });
  }
  return layers;
}
