import {
  PROGRESSIVE_FLOOR_SIGMA,
  PROGRESSIVE_MAX_LAYERS,
  PROGRESSIVE_SIGMA_PER_AMOUNT,
  fadeAlpha,
  maskAlphaAt,
  progressiveMaskStops,
  progressiveSigmaAt,
  solveProgressiveStack,
} from '../progressiveStack';
import type {
  ProgressiveEngine,
  ProgressiveStackLayer,
  ProgressiveStackOptions,
} from '../progressiveStack';
import type {
  ProgressiveBlurDirection,
  ProgressiveBlurFadeCurve,
} from '../ReactNativeProgressiveBlurViewNativeComponent';

/**
 * A model of what a browser draws for a stack of masked backdrop-filter
 * layers over an edge, apart from the solver: every row of the view keeps how
 * much of it went through each set of layers, and an error function fitted to
 * the mix of blurred edges reads the sigma, as it was read on screenshots of
 * each browser. The engine numbers are those measurements.
 */
const ENGINES = {
  blink: {
    compound: 0.09,
    carry: 0.018,
    maskPower: 1,
    drawn: 1.006,
    edge: 'mirror',
  },
  webkit: {
    compound: 0,
    carry: 0,
    maskPower: 1,
    drawn: 0.987,
    edge: 'renormalize',
  },
  gecko: {
    compound: 0.09,
    carry: 0.018,
    maskPower: 2.07,
    drawn: 1.006,
    edge: 'mirror',
  },
} as const;

// Abramowitz and Stegun 7.1.26.
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
    t;
  return Math.sign(x) * (1 - poly * Math.exp(-x * x));
}

const blurredStep = (x: number, sigma: number): number =>
  sigma > 0.01
    ? 0.5 * (1 + erf(x / (sigma * Math.SQRT2)))
    : x < 0
      ? 0
      : x > 0
        ? 1
        : 0.5;

interface Part {
  sigma: number;
  weights: number[];
}

/** `weights` blurred along the fade by a Gaussian of `sigma` rows. */
function blurRows(
  weights: number[],
  sigma: number,
  edge: 'mirror' | 'renormalize'
): number[] {
  const n = weights.length;
  if (sigma < 0.05) return weights.slice();
  const reach = Math.ceil(sigma * 3.5);
  return weights.map((_, i) => {
    let sum = 0;
    let total = 0;
    for (let k = -reach; k <= reach; k++) {
      const weight = Math.exp((-k * k) / (2 * sigma * sigma));
      let j = i + k;
      if (j < 0 || j >= n) {
        if (edge === 'renormalize') continue;
        while (j < 0 || j >= n) j = j < 0 ? -j - 1 : 2 * n - j - 1;
      }
      sum += weight * (weights[j] as number);
      total += weight;
    }
    return sum / total;
  });
}

/** The parts each of `rows` rows is made of once `layers` are drawn over a view `length` px long. */
function draw(
  layers: ProgressiveStackLayer[],
  engine: ProgressiveEngine,
  rows: number,
  length?: number
): Part[] {
  const traits = ENGINES[engine];
  let parts: Part[] = [{ sigma: 0, weights: new Array<number>(rows).fill(1) }];
  // What one blur() of `radius` draws over a backdrop already blurred by
  // `under`. A blur much weaker than what is under it carries less of it.
  const blurOver = (under: number, radius: number) => {
    const carry =
      under > 0 ? traits.carry * Math.min(1, (4 * radius) / under) : 0;
    return Math.sqrt(
      (1 + carry) * under ** 2 + radius ** 2 + traits.compound * under * radius
    );
  };
  for (const layer of layers) {
    // The blur() functions of a layer run one after the other, each over what the one before drew.
    const each = layer.radius * traits.drawn;
    const through = (sigma: number) => {
      let out = sigma;
      for (let i = 0; i < layer.repeat; i++) out = blurOver(out, each);
      return out;
    };
    const alpha = Array.from(
      { length: rows },
      (_, i) => maskAlphaAt(layer.stops, (i + 0.5) / rows) ** traits.maskPower
    );
    const next: Part[] = [];
    for (const part of parts) {
      // The layer blurs along the fade by as much as its chain blurs a sharp backdrop.
      const mixed = length
        ? blurRows(part.weights, (through(0) / length) * rows, traits.edge)
        : part.weights;
      next.push({
        sigma: part.sigma,
        weights: part.weights.map((w, i) => w * (1 - (alpha[i] as number))),
      });
      next.push({
        sigma: through(part.sigma),
        weights: mixed.map((w, i) => w * (alpha[i] as number)),
      });
    }
    parts = next.filter((part) => part.weights.some((w) => w > 1e-5));
  }
  return parts;
}

/** The sigma of the error function that fits the mix of edges at one row best, over 3.5 sigma each side. */
function read(parts: Part[], row: number): number {
  const mix = parts
    .map((part) => ({ sigma: part.sigma, weight: part.weights[row] as number }))
    .filter((part) => part.weight > 1e-6);
  const widest = Math.max(1, ...mix.map((part) => part.sigma));
  const value = (x: number) =>
    mix.reduce(
      (sum, part) => sum + part.weight * blurredStep(x, part.sigma),
      0
    );
  let sigma = widest;
  let half = 5 * widest;
  for (let pass = 0; pass < 3; pass++) {
    const xs = Array.from({ length: 121 }, (_, k) => -half + (k * half) / 60);
    const vs = xs.map(value);
    const error = (s: number) => {
      let sp = 0;
      let spp = 0;
      let sv = 0;
      let svp = 0;
      let svv = 0;
      xs.forEach((x, k) => {
        const p = blurredStep(x, s);
        const v = vs[k] as number;
        sp += p;
        spp += p * p;
        sv += v;
        svp += v * p;
        svv += v * v;
      });
      const n = xs.length;
      const b = (n * svp - sp * sv) / (n * spp - sp * sp);
      const a = (sv - b * sp) / n;
      return (
        svv -
        2 * a * sv -
        2 * b * svp +
        n * a * a +
        2 * a * b * sp +
        b * b * spp
      );
    };
    // A mix of a sharp and a soft edge has two best fits, so look over the
    // whole range before closing in on the better one.
    const steps = 48;
    const at = (k: number) => 0.05 * (half / 0.05) ** (k / steps);
    let best = Infinity;
    let bestStep = 0;
    for (let k = 0; k <= steps; k++) {
      const e = error(at(k));
      if (e < best) [best, bestStep] = [e, k];
    }
    let low = bestStep - 1;
    let high = bestStep + 1;
    for (let i = 0; i < 24; i++) {
      const a = low + (high - low) / 3;
      const b = high - (high - low) / 3;
      if (error(at(a)) < error(at(b))) high = b;
      else low = a;
    }
    sigma = at((low + high) / 2);
    half = Math.max(8, 3.5 * sigma);
  }
  return sigma;
}

/** The most the stack reads away from the iOS curve, over rows where iOS draws at least `from` px. */
function worstGap(
  direction: ProgressiveBlurDirection,
  startOffset: number,
  blurAmount: number,
  fadeCurve: ProgressiveBlurFadeCurve,
  options: ProgressiveStackOptions,
  from = 2 * PROGRESSIVE_FLOOR_SIGMA
): number {
  const layers = solveProgressiveStack(
    direction,
    startOffset,
    blurAmount,
    fadeCurve,
    options
  );
  const rows = options.length ?? 200;
  const parts = draw(layers, options.engine ?? 'blink', rows, options.length);
  let worst = 0;
  for (let row = 0; row < rows; row += Math.ceil(rows / 40)) {
    const wanted = progressiveSigmaAt(
      direction,
      startOffset,
      blurAmount,
      fadeCurve,
      (row + 0.5) / rows
    );
    if (wanted < from) continue;
    worst = Math.max(worst, Math.abs(read(parts, row) - wanted));
  }
  return worst;
}

const TOP = 'blurredTopClearBottom';

describe('the iOS curve', () => {
  it('draws 1.91 px of sigma per unit at the plateau, with no cap', () => {
    expect(PROGRESSIVE_SIGMA_PER_AMOUNT).toBe(1.91);
    expect(progressiveSigmaAt(TOP, 0.5, 20, 'easeIn', 0.25)).toBeCloseTo(38.2);
    expect(progressiveSigmaAt(TOP, 0.5, 48, 'easeIn', 0.25)).toBeCloseTo(91.68);
    expect(progressiveSigmaAt(TOP, 0.5, 80, 'easeIn', 0.25)).toBeCloseTo(152.8);
    expect(progressiveSigmaAt(TOP, 0, 0, 'easeIn', 0)).toBe(0);
    expect(progressiveSigmaAt(TOP, 0, -5, 'easeIn', 0)).toBe(0);
  });

  it('is half at the middle for smooth and an eighth for easeIn', () => {
    expect(fadeAlpha('easeIn', 0.5)).toBe(0.125);
    expect(fadeAlpha('smooth', 0.5)).toBe(0.5);
    expect(progressiveSigmaAt(TOP, 0, 20, 'easeIn', 0.5)).toBeCloseTo(4.775);
    expect(progressiveSigmaAt(TOP, 0, 20, 'smooth', 0.5)).toBeCloseTo(19.1);
  });

  it('joins 13 stops across the fade with straight lines, as the iOS mask does', () => {
    const stops = progressiveMaskStops(TOP, 0, 'easeIn');
    // A plateau stop, then 13 across the fade.
    expect(stops).toHaveLength(14);
    expect(stops[1]).toEqual([0, 1]);
    expect(stops[7]).toEqual([0.5, 0.125]);
    expect(stops[13]).toEqual([1, 0]);
    // Between two stops the mask is the chord, a little over the cube.
    const between = maskAlphaAt(stops, 1 / 24);
    expect(between).toBeCloseTo((1 + (11 / 12) ** 3) / 2);
    expect(between).toBeGreaterThan((23 / 24) ** 3);
  });

  it('starts the fade after a plateau of startOffset, from the blurred edge', () => {
    for (const p of [0, 0.2, 0.4]) {
      expect(maskAlphaAt(progressiveMaskStops(TOP, 0.4, 'easeIn'), p)).toBe(1);
      expect(
        maskAlphaAt(
          progressiveMaskStops('blurredBottomClearTop', 0.4, 'easeIn'),
          1 - p
        )
      ).toBe(1);
    }
    expect(
      maskAlphaAt(progressiveMaskStops(TOP, 0.4, 'easeIn'), 0.7)
    ).toBeCloseTo(0.125);
    expect(
      maskAlphaAt(
        progressiveMaskStops('blurredRightToClearLeft', 0.4, 'easeIn'),
        0.3
      )
    ).toBeCloseTo(0.125);
    expect(maskAlphaAt(progressiveMaskStops(TOP, 2, 'easeIn'), 0.99)).toBe(1);
  });

  it('fades over 20% at each side for the two center directions', () => {
    const center = progressiveMaskStops(
      'blurredCenterClearTopAndBottom',
      0.1,
      'easeIn'
    );
    expect(maskAlphaAt(center, 0.05)).toBe(0);
    expect(maskAlphaAt(center, 0.2)).toBeCloseTo(0.125);
    expect(maskAlphaAt(center, 0.5)).toBe(1);
    expect(maskAlphaAt(center, 0.8)).toBeCloseTo(0.125);
    const edges = progressiveMaskStops(
      'blurredTopAndBottomClearCenter',
      0.1,
      'easeIn'
    );
    expect(maskAlphaAt(edges, 0.05)).toBe(1);
    expect(maskAlphaAt(edges, 0.2)).toBeCloseTo(0.125);
    expect(maskAlphaAt(edges, 0.5)).toBe(0);
    expect(maskAlphaAt(edges, 0.95)).toBe(1);
  });

  it('keeps the center fade 1% in from the edges at startOffset 0, as iOS does', () => {
    const center = progressiveMaskStops(
      'blurredCenterClearTopAndBottom',
      0,
      'easeIn'
    );
    expect(maskAlphaAt(center, 0.01)).toBe(0);
    expect(maskAlphaAt(center, 0.21)).toBeCloseTo(1);
    const clamped = progressiveMaskStops(
      'blurredCenterClearTopAndBottom',
      0.9,
      'easeIn'
    );
    expect(maskAlphaAt(clamped, 0.3)).toBe(0);
    expect(maskAlphaAt(clamped, 0.5)).toBe(1);
  });
});

describe('solveProgressiveStack', () => {
  it('halves the levels down from the plateau, weakest layer first', () => {
    const layers = solveProgressiveStack(TOP, 0, 20, 'easeIn', {
      engine: 'webkit',
    });
    expect(layers.map((l) => Number(l.radius.toFixed(2)))).toEqual([
      1.42, 4.63, 8.38, 16.76, 33.52,
    ]);
    // Each level is the root of the sum of squares of the radii up to it: 1.4, 4.78, 9.55, 19.1 and 38.2 px.
    let variance = 0;
    const levels = layers.map((l) => {
      variance += (l.radius * 0.987) ** 2;
      return Math.sqrt(variance);
    });
    [1.4, 4.775, 9.55, 19.1, 38.2].forEach((level, i) => {
      expect(levels[i]).toBeCloseTo(level, 2);
    });
  });

  it('draws fewer layers for a weak blur and more for a strong one', () => {
    const count = (amount: number) =>
      solveProgressiveStack(TOP, 0, amount, 'easeIn', { engine: 'webkit' })
        .length;
    expect(count(0.5)).toBe(1);
    expect(count(4)).toBe(3);
    expect(count(10)).toBe(4);
    expect(count(20)).toBe(5);
    expect(count(48)).toBe(6);
    expect(count(80)).toBe(7);
    expect(count(100)).toBe(7);
  });

  it('draws nothing for no blur', () => {
    for (const amount of [0, -5, NaN, Infinity]) {
      expect(solveProgressiveStack(TOP, 0, amount)).toEqual([]);
    }
  });

  it('shows every layer over the plateau and none at the clear edge', () => {
    const layers = solveProgressiveStack(TOP, 0.3, 20, 'easeIn', {
      engine: 'webkit',
    });
    for (const layer of layers) {
      expect(maskAlphaAt(layer.stops, 0)).toBe(1);
      expect(maskAlphaAt(layer.stops, 0.29)).toBe(1);
      expect(maskAlphaAt(layer.stops, 1)).toBe(0);
    }
    // A stronger layer ends sooner.
    const ends = layers.map(
      (layer) => layer.stops.find(([, alpha]) => alpha === 0)?.[0] ?? 1
    );
    for (let i = 1; i < ends.length; i++) {
      expect(ends[i]).toBeLessThan(ends[i - 1] as number);
    }
  });

  it('keeps the stops of every mask in order, with alphas from 0 to 1', () => {
    const directions: ProgressiveBlurDirection[] = [
      'blurredTopClearBottom',
      'blurredBottomClearTop',
      'blurredLeftToClearRight',
      'blurredRightToClearLeft',
      'blurredCenterClearTopAndBottom',
      'blurredTopAndBottomClearCenter',
    ];
    for (const direction of directions) {
      for (const curve of ['easeIn', 'smooth'] as const) {
        for (const engine of ['blink', 'webkit', 'gecko'] as const) {
          const layers = solveProgressiveStack(direction, 0.1, 30, curve, {
            engine,
            length: 300,
            devicePixelRatio: 2,
          });
          expect(layers.length).toBeGreaterThan(3);
          for (const layer of layers) {
            expect(layer.radius).toBeGreaterThan(0);
            expect(layer.stops[0]?.[0]).toBe(0);
            expect(layer.stops[layer.stops.length - 1]?.[0]).toBe(1);
            layer.stops.forEach(([position, alpha], i) => {
              expect(alpha).toBeGreaterThanOrEqual(0);
              expect(alpha).toBeLessThanOrEqual(1);
              if (i > 0) {
                expect(position).toBeGreaterThan(
                  layer.stops[i - 1]?.[0] as number
                );
              }
            });
          }
        }
      }
    }
  });

  it('mirrors the stack with the direction', () => {
    const top = solveProgressiveStack(TOP, 0.2, 20, 'smooth');
    const bottom = solveProgressiveStack(
      'blurredBottomClearTop',
      0.2,
      20,
      'smooth'
    );
    expect(bottom.map((l) => l.radius)).toEqual(top.map((l) => l.radius));
    for (const p of [0.1, 0.35, 0.6, 0.85]) {
      top.forEach((layer, i) => {
        expect(maskAlphaAt(bottom[i]?.stops ?? [], 1 - p)).toBeCloseTo(
          maskAlphaAt(layer.stops, p),
          2
        );
      });
    }
  });

  it('moves a Chrome radius out of the range where Chrome draws less than asked', () => {
    // 33 px is a little over 32, where Chrome draws about 32 px. The top layer
    // asks for 1.14 x 32 px instead, and its mask lets less of it show.
    const layers = solveProgressiveStack(TOP, 0.5, 20, 'easeIn', {
      engine: 'blink',
    });
    const top = layers[layers.length - 1] as ProgressiveStackLayer;
    expect(top.radius * 1.006).toBeCloseTo(32 * 1.14, 5);
    expect(maskAlphaAt(top.stops, 0)).toBeLessThan(0.95);
    // Twice the device px per CSS px moves the range to half the radius.
    const dense = solveProgressiveStack(TOP, 0.5, 10, 'easeIn', {
      engine: 'blink',
      devicePixelRatio: 2,
    });
    expect((dense[dense.length - 1]?.radius ?? 0) * 1.006).toBeCloseTo(
      (32 * 1.14) / 2,
      5
    );
  });

  it('chains blur functions in Firefox, where one stops blurring at 100 device px', () => {
    const top = (ratio: number) => {
      const layers = solveProgressiveStack(TOP, 0.5, 48, 'easeIn', {
        engine: 'gecko',
        devicePixelRatio: ratio,
      });
      expect(layers).toHaveLength(6);
      return layers[5] as ProgressiveStackLayer;
    };
    // What the layer draws over the 45.84 px of the layers under it: each of its blur() functions over the one before.
    const reaches = (layer: ProgressiveStackLayer) => {
      let sigma = 91.68 / 2;
      const each = layer.radius * 1.006;
      for (let i = 0; i < layer.repeat; i++) {
        sigma = Math.sqrt(1.018 * sigma ** 2 + each ** 2 + 0.09 * sigma * each);
      }
      return sigma;
    };
    // The strongest layer asks for 77 px, which one blur() draws at 1 device px per CSS px.
    expect(top(1).repeat).toBe(1);
    expect(top(1).radius * 1.006).toBeCloseTo(77.1, 1);
    // At 2 one blur() stops at 49 px, and at 3 at 32.7 px.
    expect(top(2).repeat).toBe(3);
    expect(top(2).radius * 1.006 * 2).toBeLessThanOrEqual(98);
    expect(top(3).repeat).toBe(5);
    expect(top(3).radius * 1.006 * 3).toBeLessThanOrEqual(98);
    // The chain reaches the same plateau as the one blur().
    for (const ratio of [1, 2, 3]) {
      expect(reaches(top(ratio))).toBeCloseTo(91.68, 0);
    }
    // The other engines have no such limit.
    for (const engine of ['blink', 'webkit'] as const) {
      for (const layer of solveProgressiveStack(TOP, 0, 100, 'easeIn', {
        engine,
        devicePixelRatio: 3,
      })) {
        expect(layer.repeat).toBe(1);
      }
    }
    expect(
      solveProgressiveStack(TOP, 0, 100, 'easeIn', {
        engine: 'gecko',
        devicePixelRatio: 3,
        length: 2000,
      }).length
    ).toBeLessThanOrEqual(PROGRESSIVE_MAX_LAYERS);
  });

  it('takes the square root of the alpha in Firefox, which masks a layer twice', () => {
    const blink = solveProgressiveStack(TOP, 0, 10, 'smooth', {
      engine: 'webkit',
    });
    const gecko = solveProgressiveStack(TOP, 0, 10, 'smooth', {
      engine: 'gecko',
    });
    const a = maskAlphaAt(blink[blink.length - 1]?.stops ?? [], 0.3);
    const b = maskAlphaAt(gecko[gecko.length - 1]?.stops ?? [], 0.3);
    expect(a).toBeGreaterThan(0.2);
    expect(a).toBeLessThan(0.9);
    expect(b).toBeGreaterThan(a);
  });
});

describe('the stack against the iOS curve', () => {
  // The lab measured Chrome, Safari and Firefox within about 1 px of these
  // readings up to amount 48. Over a view much longer than its blur:
  it.each([
    [10, 0.5],
    [20, 0.5],
    [48, 0.8],
    [80, 1.6],
  ])('amount %d reads within %f px of iOS on both curves', (amount, px) => {
    for (const curve of ['easeIn', 'smooth'] as const) {
      for (const engine of ['blink', 'webkit', 'gecko'] as const) {
        expect(worstGap(TOP, 0, amount, curve, { engine })).toBeLessThan(px);
      }
    }
  });

  it('holds the plateau of every direction', () => {
    const directions: ProgressiveBlurDirection[] = [
      'blurredBottomClearTop',
      'blurredLeftToClearRight',
      'blurredCenterClearTopAndBottom',
      'blurredTopAndBottomClearCenter',
    ];
    for (const direction of directions) {
      expect(
        worstGap(direction, 0.1, 20, 'easeIn', { engine: 'webkit' })
      ).toBeLessThan(0.6);
    }
  });

  // A layer blurs along the fade too. Over a short view that mixes in rows
  // the weaker layers have not reached, and the strongest part reads low.
  it('makes up for a view that is short for its blur when it knows the length', () => {
    for (const engine of ['blink', 'webkit'] as const) {
      const unaware = solveProgressiveStack(TOP, 0, 48, 'easeIn', { engine });
      const aware = solveProgressiveStack(TOP, 0, 48, 'easeIn', {
        engine,
        length: 260,
      });
      const reads = (layers: ProgressiveStackLayer[]) =>
        read(draw(layers, engine, 260, 260), 3);
      const wanted = progressiveSigmaAt(TOP, 0, 48, 'easeIn', 3.5 / 260);
      expect(wanted - reads(unaware)).toBeGreaterThan(3);
      expect(Math.abs(wanted - reads(aware))).toBeLessThan(1.2);
      expect(
        worstGap(TOP, 0, 48, 'easeIn', { engine, length: 260 })
      ).toBeLessThan(1.5);
    }
  });
});
