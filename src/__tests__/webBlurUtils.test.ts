import { materialFor } from '../materials';
import {
  PROGRESSIVE_MAX_LAYERS,
  PROGRESSIVE_SIGMA_PER_AMOUNT,
  blurLayerStyle,
  fadeAlpha,
  getProgressiveLayers,
  getProgressiveTintGradient,
  materialFraction,
  progressiveTintScale,
  supportsBackdropFilter,
  tintRgba,
} from '../webBlurUtils';

describe('supportsBackdropFilter', () => {
  it('reports false in a CSS-less environment (Node / SSR)', () => {
    expect(supportsBackdropFilter()).toBe(false);
  });
});

describe('materialFraction', () => {
  it('fraction clamps edge amounts as iOS does', () => {
    expect(materialFraction(0)).toBe(0);
    expect(materialFraction(-5)).toBe(0);
    expect(materialFraction(Number.NaN)).toBe(1);
    expect(materialFraction(Number.POSITIVE_INFINITY)).toBe(1);
    expect(materialFraction(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(materialFraction(250)).toBe(1);
    expect(materialFraction(50)).toBe(0.5);
  });
});

describe('tintRgba', () => {
  it('scales only the alpha of a token tint', () => {
    expect(tintRgba('#F6F7F6CC')).toBe('rgba(246, 247, 246, 0.8)');
    expect(tintRgba('#F6F7F6CC', 0.5)).toBe('rgba(246, 247, 246, 0.4)');
  });
});

describe('blurLayerStyle', () => {
  const material = materialFor('systemMaterial', 'light');

  it('scales the material with the amount', () => {
    expect(blurLayerStyle(material, 50, true)).toEqual({
      backgroundColor: 'rgba(246, 247, 246, 0.4)',
      backdropFilter: 'blur(14.7px) saturate(1.33)',
      WebkitBackdropFilter: 'blur(14.7px) saturate(1.33)',
    });
    expect(blurLayerStyle(material, 100, true).backdropFilter).toBe(
      'blur(29.4px) saturate(1.66)'
    );
  });

  it('draws nothing at amount 0', () => {
    expect(blurLayerStyle(material, 0, true)).toEqual({
      backgroundColor: 'transparent',
    });
    expect(blurLayerStyle(material, -5, true)).toEqual({
      backgroundColor: 'transparent',
    });
  });

  it('degrades to the scaled tint without backdrop-filter support', () => {
    expect(blurLayerStyle(materialFor('dark', 'light'), 40, false)).toEqual({
      backgroundColor: 'rgba(28, 28, 28, 0.292)',
    });
  });

  it('detects backdrop-filter support by default', () => {
    jest.isolateModules(() => {
      (globalThis as { CSS?: unknown }).CSS = {
        supports: jest.fn().mockReturnValue(true),
      };
      try {
        // Fresh module instance so the memoized support check re-runs.
        const utils =
          require('../webBlurUtils') as typeof import('../webBlurUtils');
        const style = utils.blurLayerStyle(material, 400);
        expect(style.backdropFilter).toBe('blur(29.4px) saturate(1.66)');
        expect(style.WebkitBackdropFilter).toBe(style.backdropFilter);
      } finally {
        delete (globalThis as { CSS?: unknown }).CSS;
      }
    });
  });
});

describe('getProgressiveLayers', () => {
  const alphas = (mask: string | undefined) =>
    [...(mask ?? '').matchAll(/rgba\(0, 0, 0, ([\d.]+)\) ([\d.]+)%/g)].map(
      (m) => [Number(m[2]), Number(m[1])] as const
    );

  it('stacks a layer per level of blur, weakest first', () => {
    const layers = getProgressiveLayers('blurredTopClearBottom', 0, 20);
    expect(layers.map((l) => l.radius)).toEqual([
      1.39, 4.47, 9.07, 15.69, 36.26,
    ]);
    expect(
      getProgressiveLayers('blurredTopClearBottom', 0, 20, 'easeIn', {
        engine: 'webkit',
      }).map((l) => l.radius)
    ).toEqual([1.42, 4.63, 8.38, 16.76, 33.52]);
  });

  it('progressive strength is 1.91 px per unit and keeps growing past 48', () => {
    expect(PROGRESSIVE_SIGMA_PER_AMOUNT).toBe(1.91);
    // The radii of Safari compound as the root of the sum of squares, 1.3% short of what is asked.
    const plateau = (amount: number) =>
      Math.hypot(
        ...getProgressiveLayers('blurredTopClearBottom', 0, amount, 'easeIn', {
          engine: 'webkit',
        }).map((l) => l.radius * 0.987)
      );
    expect(plateau(20)).toBeCloseTo(38.2, 1);
    expect(plateau(48)).toBeCloseTo(91.68, 1);
    expect(plateau(60)).toBeCloseTo(114.6, 1);
    expect(plateau(100)).toBeCloseTo(191, 1);
  });

  it('writes one blur() per layer, and a chain of them past the limit of Firefox', () => {
    for (const layer of getProgressiveLayers('blurredTopClearBottom', 0, 48)) {
      expect(layer.filter).toBe(`blur(${layer.radius}px)`);
    }
    const layers = getProgressiveLayers(
      'blurredTopClearBottom',
      0.5,
      48,
      'easeIn',
      { engine: 'gecko', devicePixelRatio: 2 }
    );
    expect(layers).toHaveLength(6);
    expect(layers[4]?.filter).toBe('blur(38.33px)');
    expect(layers[5]?.filter).toBe('blur(42.04px) blur(42.04px) blur(42.04px)');
  });

  it('draws at most PROGRESSIVE_MAX_LAYERS layers, and none for no blur', () => {
    expect(PROGRESSIVE_MAX_LAYERS).toBe(12);
    expect(getProgressiveLayers('blurredTopClearBottom', 0, 0)).toEqual([]);
    expect(getProgressiveLayers('blurredTopClearBottom', 2, -5)).toEqual([]);
    expect(getProgressiveLayers('blurredTopClearBottom', 0, NaN)).toEqual([]);
    expect(
      getProgressiveLayers('blurredTopClearBottom', 0, 200, 'easeIn', {
        engine: 'gecko',
        devicePixelRatio: 3,
      }).length
    ).toBeLessThanOrEqual(PROGRESSIVE_MAX_LAYERS);
  });

  it('anchors every mask at the blurred edge and ends a stronger layer sooner', () => {
    const layers = getProgressiveLayers(
      'blurredTopClearBottom',
      0,
      20,
      'easeIn',
      {
        engine: 'webkit',
      }
    );
    expect(layers[4]?.maskImage).toBe(
      'linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.646) 8.33%, ' +
        'rgba(0, 0, 0, 0.513) 11.67%, rgba(0, 0, 0, 0.399) 14.17%, rgba(0, 0, 0, 0.13) 19.17%, ' +
        'rgba(0, 0, 0, 0.076) 20%, rgba(0, 0, 0, 0) 20.83%, rgba(0, 0, 0, 0) 100%)'
    );
    const ends = layers.map(
      (l) => alphas(l.maskImage).find(([, alpha]) => alpha === 0)?.[0]
    );
    expect(ends[0]).toBe(100);
    for (let i = 1; i < ends.length; i++) {
      expect(ends[i]).toBeLessThan(ends[i - 1] as number);
    }
  });

  it('writes every mask from the top or the left of the view', () => {
    const first = (direction: Parameters<typeof getProgressiveLayers>[0]) =>
      getProgressiveLayers(direction, 0, 20)[0]?.maskImage ?? '';
    expect(first('blurredTopClearBottom')).toMatch(
      /^linear-gradient\(to bottom, rgba\(0, 0, 0, 1\) 0%, .* rgba\(0, 0, 0, 0\) 100%\)$/
    );
    expect(first('blurredBottomClearTop')).toMatch(
      /^linear-gradient\(to bottom, rgba\(0, 0, 0, 0\) 0%, .* rgba\(0, 0, 0, 1\) 100%\)$/
    );
    expect(first('blurredLeftToClearRight')).toMatch(
      /^linear-gradient\(to right, rgba\(0, 0, 0, 1\) 0%, .* rgba\(0, 0, 0, 0\) 100%\)$/
    );
    expect(first('blurredRightToClearLeft')).toMatch(
      /^linear-gradient\(to right, rgba\(0, 0, 0, 0\) 0%, .* rgba\(0, 0, 0, 1\) 100%\)$/
    );
  });

  it('mirrors the stops around the center for the two center directions', () => {
    for (const direction of [
      'blurredCenterClearTopAndBottom',
      'blurredTopAndBottomClearCenter',
    ] as const) {
      const blurredEdges = direction === 'blurredTopAndBottomClearCenter';
      for (const layer of getProgressiveLayers(direction, 0.1, 20)) {
        const stops = alphas(layer.maskImage);
        expect(stops[0]).toEqual([0, blurredEdges ? stops[0]?.[1] : 0]);
        expect(stops[stops.length - 1]?.[0]).toBe(100);
        expect(stops[0]?.[1]).toBe(stops[stops.length - 1]?.[1]);
        // The alpha at a point, straight between its two stops.
        const at = (position: number) => {
          const next = stops.findIndex(([p]) => p >= position);
          const [p0, a0] = stops[Math.max(next - 1, 0)] as (typeof stops)[0];
          const [p1, a1] = stops[next] as (typeof stops)[0];
          return p1 > p0 ? a0 + ((a1 - a0) * (position - p0)) / (p1 - p0) : a1;
        };
        for (let position = 1; position < 50; position += 1.5) {
          expect(at(100 - position)).toBeCloseTo(at(position), 2);
        }
      }
    }
  });

  it('delays the ramp behind a fully blurred plateau via startOffset', () => {
    const layers = getProgressiveLayers(
      'blurredTopClearBottom',
      0.3,
      20,
      'easeIn',
      {
        engine: 'webkit',
      }
    );
    for (const layer of layers) {
      const stops = alphas(layer.maskImage);
      expect(stops[0]).toEqual([0, 1]);
      expect(stops[1]?.[0]).toBeGreaterThanOrEqual(29);
      expect(stops[1]?.[1]).toBeGreaterThan(0.99);
    }
    // With no fade left, every layer shows everywhere.
    expect(
      getProgressiveLayers('blurredTopClearBottom', 2, 20, 'easeIn', {
        engine: 'webkit',
      }).map((l) => l.maskImage)
    ).toEqual(
      new Array(5).fill(
        'linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 1) 100%)'
      )
    );
  });

  it('works the stack out again for the length of the view', () => {
    const long = getProgressiveLayers(
      'blurredTopClearBottom',
      0,
      48,
      'easeIn',
      {
        engine: 'webkit',
      }
    );
    const short = getProgressiveLayers(
      'blurredTopClearBottom',
      0,
      48,
      'easeIn',
      {
        engine: 'webkit',
        length: 200,
      }
    );
    expect(short).toHaveLength(long.length);
    // The strongest layer blurs more over a short view, to make up for the rows it mixes in.
    expect(short[5]?.radius).toBeGreaterThan((long[5]?.radius ?? 0) * 1.05);
    expect(short[0]?.radius).toBe(long[0]?.radius);
  });
});

describe('fadeCurve smooth', () => {
  it('is half at the middle', () => {
    expect(fadeAlpha('easeIn', 0.5)).toBe(0.125);
    expect(fadeAlpha('smooth', 0.5)).toBe(0.5);
  });

  it('smooth layers keep the radii and reach further into the fade', () => {
    const smooth = getProgressiveLayers(
      'blurredTopClearBottom',
      0,
      20,
      'smooth'
    );
    const easeIn = getProgressiveLayers('blurredTopClearBottom', 0, 20);
    expect(smooth.map((l) => l.radius)).toEqual(easeIn.map((l) => l.radius));
    // The strongest layer ends where the curve falls to half the plateau: at 50% of the fade, and at 20.6% for easeIn.
    const end = (mask: string | undefined) =>
      Number(mask?.match(/rgba\(0, 0, 0, 0\) ([\d.]+)%/)?.[1]);
    expect(end(smooth[4]?.maskImage)).toBe(50);
    expect(end(easeIn[4]?.maskImage)).toBeCloseTo(20.8, 1);
  });

  it('smooth tint is half at the middle', () => {
    const list = getProgressiveTintGradient(
      'blurredTopClearBottom',
      0,
      '#FF000080',
      1,
      'smooth'
    )
      .replace(/^linear-gradient\([^,]+, /, '')
      .split(/, (?=rgba)/);
    expect(list[4]).toBe(`${tintRgba('#FF000080', 0.5)} 50%`);
    expect(list[6]).toBe(`${tintRgba('#FF000080', 0.15625)} 75%`);
  });
});

describe('progressiveEngine', () => {
  const withSupports = (
    supports: ((property: string, value: string) => boolean) | undefined,
    run: () => void
  ) => {
    const scope = globalThis as { CSS?: unknown };
    const before = scope.CSS;
    scope.CSS = supports ? { supports } : undefined;
    try {
      jest.isolateModules(run);
    } finally {
      scope.CSS = before;
    }
  };
  const found = () =>
    (
      require('../webBlurUtils') as typeof import('../webBlurUtils')
    ).progressiveEngine();

  it('is blink where there is no CSS API', () => {
    withSupports(undefined, () => expect(found()).toBe('blink'));
  });

  it('tells the engines apart by what only one of them parses', () => {
    withSupports(
      (property) => property === '-moz-appearance',
      () => expect(found()).toBe('gecko')
    );
    withSupports(
      (property, value) =>
        property === 'font' && value === '-apple-system-body',
      () => expect(found()).toBe('webkit')
    );
    withSupports(
      () => false,
      () => expect(found()).toBe('blink')
    );
  });
});

describe('getProgressiveTintGradient', () => {
  const RED = '#FF0000FF';
  const stops = (gradient: string) =>
    gradient
      .replace(/^linear-gradient\([^,]+, /, '')
      .replace(/\)$/, '')
      .split(/, (?=rgba)/);

  it('progressive tint follows the cube', () => {
    expect(getProgressiveTintGradient('blurredTopClearBottom', 0, RED)).toBe(
      'linear-gradient(to bottom, rgba(255, 0, 0, 1) 0%, rgba(255, 0, 0, 0.67) 12.5%, ' +
        'rgba(255, 0, 0, 0.422) 25%, rgba(255, 0, 0, 0.244) 37.5%, rgba(255, 0, 0, 0.125) 50%, ' +
        'rgba(255, 0, 0, 0.053) 62.5%, rgba(255, 0, 0, 0.016) 75%, rgba(255, 0, 0, 0.002) 87.5%, ' +
        'rgba(255, 0, 0, 0) 100%)'
    );
  });

  it('scales the token alpha and starts the fade after the plateau', () => {
    const gradient = getProgressiveTintGradient(
      'blurredBottomClearTop',
      0.3,
      '#00000080'
    );
    expect(gradient.startsWith('linear-gradient(to top, ')).toBe(true);
    const list = stops(gradient);
    expect(list).toHaveLength(9);
    expect(list[0]).toBe(`${tintRgba('#00000080')} 30%`);
    expect(list[4]).toBe(`${tintRgba('#00000080', 0.125)} 65%`);
    expect(list[8]).toBe('rgba(0, 0, 0, 0) 100%');
  });

  it('runs along x for the left and right directions', () => {
    expect(
      getProgressiveTintGradient('blurredLeftToClearRight', 0, RED)
    ).toMatch(/^linear-gradient\(to right, /);
    expect(
      getProgressiveTintGradient('blurredRightToClearLeft', 0, RED)
    ).toMatch(/^linear-gradient\(to left, /);
  });

  it('eases into the center plateau from both edges for blurredCenterClearTopAndBottom', () => {
    const list = stops(
      getProgressiveTintGradient('blurredCenterClearTopAndBottom', 0.2, RED)
    );
    expect(list).toHaveLength(18);
    expect(list[0]).toBe('rgba(255, 0, 0, 0) 20%');
    expect(list[4]).toBe('rgba(255, 0, 0, 0.125) 30%');
    expect(list[8]).toBe('rgba(255, 0, 0, 1) 40%');
    expect(list[9]).toBe('rgba(255, 0, 0, 1) 60%');
    expect(list[13]).toBe('rgba(255, 0, 0, 0.125) 70%');
    expect(list[17]).toBe('rgba(255, 0, 0, 0) 80%');
  });

  it('eases out of both edge plateaus for blurredTopAndBottomClearCenter', () => {
    const list = stops(
      getProgressiveTintGradient('blurredTopAndBottomClearCenter', 0.2, RED)
    );
    expect(list).toHaveLength(18);
    expect(list[0]).toBe('rgba(255, 0, 0, 1) 20%');
    expect(list[4]).toBe('rgba(255, 0, 0, 0.125) 30%');
    expect(list[8]).toBe('rgba(255, 0, 0, 0) 40%');
    expect(list[9]).toBe('rgba(255, 0, 0, 0) 60%');
    expect(list[13]).toBe('rgba(255, 0, 0, 0.125) 70%');
    expect(list[17]).toBe('rgba(255, 0, 0, 1) 80%');
  });
});

describe('progressiveTintScale', () => {
  it('progressive tint fades in over the first 10 units', () => {
    expect(progressiveTintScale(0)).toBe(0);
    expect(progressiveTintScale(-5)).toBe(0);
    expect(progressiveTintScale(5)).toBe(0.5);
    expect(progressiveTintScale(10)).toBe(1);
    expect(progressiveTintScale(40)).toBe(1);
    expect(progressiveTintScale(Number.NaN)).toBe(1);
  });

  it('scales every stop of the tint gradient', () => {
    const gradient = getProgressiveTintGradient(
      'blurredTopClearBottom',
      0,
      '#FF0000FF',
      0.5
    );
    expect(gradient).toContain('rgba(255, 0, 0, 0.5) 0%');
    expect(gradient).toContain('rgba(255, 0, 0, 0.063) 50%');
  });
});

describe('useDevicePixelRatio', () => {
  const TestRenderer = require('react-test-renderer');
  const { act } = TestRenderer;
  const { createElement } = require('react');
  const { useDevicePixelRatio } = require('../webBlurUtils');
  const page = globalThis as {
    devicePixelRatio?: number;
    matchMedia?: unknown;
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  };

  afterEach(() => {
    delete page.devicePixelRatio;
    delete page.matchMedia;
  });

  it('follows a zoom, with a new query for every ratio', () => {
    page.IS_REACT_ACT_ENVIRONMENT = true;
    page.devicePixelRatio = 2;
    const queries: Array<{ query: string; listeners: Array<() => void> }> = [];
    page.matchMedia = (query: string) => {
      const entry = { query, listeners: [] as Array<() => void> };
      queries.push(entry);
      return {
        addEventListener: (_type: string, listener: () => void) =>
          entry.listeners.push(listener),
        removeEventListener: (_type: string, listener: () => void) => {
          entry.listeners = entry.listeners.filter(
            (other) => other !== listener
          );
        },
      };
    };
    const seen: number[] = [];
    const Probe = () => {
      seen.push(useDevicePixelRatio());
      return null;
    };
    let renderer: { unmount(): void };
    act(() => {
      renderer = TestRenderer.create(createElement(Probe));
    });
    expect(seen[seen.length - 1]).toBe(2);
    expect(queries.map((entry) => entry.query)).toEqual([
      '(resolution: 2dppx)',
    ]);

    // The page is zoomed: the query stops matching and says so.
    page.devicePixelRatio = 3;
    act(() => queries[0]!.listeners[0]!());
    expect(seen[seen.length - 1]).toBe(3);
    expect(queries[0]!.listeners).toHaveLength(0);
    expect(queries[1]!.query).toBe('(resolution: 3dppx)');
    expect(queries[1]!.listeners).toHaveLength(1);

    act(() => renderer.unmount());
    expect(queries[1]!.listeners).toHaveLength(0);
  });

  it('is 1 where there is no window to ask', () => {
    const seen: number[] = [];
    const Probe = () => {
      seen.push(useDevicePixelRatio());
      return null;
    };
    let renderer: { unmount(): void };
    act(() => {
      renderer = TestRenderer.create(createElement(Probe));
    });
    act(() => renderer.unmount());
    expect(seen).toEqual([1]);
  });
});
