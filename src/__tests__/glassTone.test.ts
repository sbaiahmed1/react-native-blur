import { fitOptics } from '../glassLens';
import { GLASS_LOOKS, shadowFor } from '../glassLook';
import {
  applyAffine,
  blurFor,
  castCss,
  composeAffine,
  flatTint,
  frostReach,
  matrixValues,
  saturationAffine,
  shadedTint,
  standInBlur,
  thickness,
  tintAffine,
  toneColor,
  toneCss,
  toneFor,
  toneSteps,
} from '../glassTone';
import type { ColorAffine, GlassTintRule, GlassTone, Rgb } from '../glassTone';

const levels = (colour: Rgb): number[] =>
  colour.map((channel) => Math.round(channel * 255));
const rgb = (red: number, green: number, blue: number): Rgb => [
  red / 255,
  green / 255,
  blue / 255,
];
/** The largest difference between two colours, in levels of 255. */
const apart = (a: readonly number[], b: readonly number[]): number =>
  Math.max(...a.map((value, index) => Math.abs(value - b[index]!)));

const IDENTITY: ColorAffine = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const RULE: GlassTintRule = GLASS_LOOKS.clear.light.tint;

describe('saturationAffine', () => {
  it('leaves colours alone at 1', () => {
    const affine = saturationAffine(1);
    affine.forEach((cell, index) =>
      expect(cell).toBeCloseTo(IDENTITY[index]!, 10)
    );
  });

  it('keeps a grey grey, whatever the saturation', () => {
    expect(levels(applyAffine(saturationAffine(2.5), rgb(90, 90, 90)))).toEqual(
      [90, 90, 90]
    );
  });

  it('turns a colour into its brightness at 0', () => {
    const [red, green, blue] = applyAffine(saturationAffine(0), [1, 0, 0]);
    expect(red).toBeCloseTo(0.2126, 6);
    expect(green).toBeCloseTo(red, 10);
    expect(blue).toBeCloseTo(red, 10);
  });

  it('scales and lifts the result', () => {
    expect(
      levels(applyAffine(saturationAffine(1, 0.5, 0.25), rgb(255, 0, 102)))
    ).toEqual([191, 64, 115]);
  });
});

describe('composeAffine', () => {
  it('applies the first transform and then the second', () => {
    const first = saturationAffine(1.4, 0.8, 0.1);
    const second = tintAffine([0, 0.5, 1], 0.4, RULE);
    const colour = rgb(120, 60, 200);
    const once = applyAffine(composeAffine(second, first), colour);
    const twice = applyAffine(second, applyAffine(first, colour));
    once.forEach((channel, index) =>
      expect(channel).toBeCloseTo(twice[index]!, 10)
    );
  });
});

describe('matrixValues', () => {
  it('writes the rows of an feColorMatrix and leaves alpha alone', () => {
    expect(matrixValues(IDENTITY)).toBe(
      '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0'
    );
    expect(
      matrixValues(saturationAffine(1, 0.5, 0.125)).split(' ')
    ).toHaveLength(20);
  });
});

describe('the tones of the glass types', () => {
  // Flat colours behind UIGlassEffect on the iOS 27.3 simulator, and what the
  // middle of the glass showed.
  const cases: Array<[string, GlassTone, Array<[Rgb, number[]]>]> = [
    [
      'clear',
      GLASS_LOOKS.clear.light.tone,
      [
        [rgb(0, 0, 0), [32, 32, 32]],
        [rgb(28, 28, 28), [59, 59, 59]],
        [rgb(128, 128, 128), [154, 154, 154]],
        [rgb(224, 224, 224), [246, 246, 246]],
        [rgb(240, 240, 240), [255, 255, 255]],
        [rgb(255, 0, 0), [255, 26, 26]],
        [rgb(0, 255, 0), [13, 255, 13]],
        [rgb(60, 200, 60), [79, 227, 79]],
        [rgb(128, 64, 0), [160, 92, 24]],
      ],
    ],
    [
      'regular, light scheme',
      GLASS_LOOKS.regular.light.tone,
      [
        [rgb(0, 0, 0), [134, 134, 134]],
        [rgb(128, 128, 128), [198, 198, 198]],
        [rgb(255, 255, 255), [254, 254, 254]],
        [rgb(255, 0, 0), [255, 112, 111]],
        [rgb(0, 0, 255), [126, 127, 255]],
        [rgb(60, 200, 60), [120, 250, 121]],
        [rgb(0, 64, 128), [110, 171, 231]],
      ],
    ],
    [
      'regular, dark scheme',
      // The glass over the patches was 100 pt high, not yet thick.
      toneFor(
        GLASS_LOOKS.regular.dark.tone,
        GLASS_LOOKS.regular.dark.thinTone,
        100
      ),
      [
        [rgb(0, 0, 0), [32, 32, 32]],
        [rgb(64, 64, 64), [84, 84, 84]],
        [rgb(128, 128, 128), [119, 119, 119]],
        [rgb(192, 192, 192), [133, 133, 133]],
        // Dark glass dims a white backdrop below a light grey one.
        [rgb(255, 255, 255), [128, 128, 128]],
        [rgb(0, 255, 0), [0, 191, 0]],
        [rgb(255, 255, 0), [143, 143, 0]],
        [rgb(60, 200, 60), [41, 163, 41]],
        [rgb(150, 200, 255), [99, 138, 181]],
      ],
    ],
  ];

  it.each(cases)(
    '%s glass colours a backdrop as iOS does',
    (_name, tone, list) => {
      for (const [backdrop, seen] of list) {
        expect(
          apart(levels(toneColor(tone, backdrop)), seen)
        ).toBeLessThanOrEqual(5);
      }
    }
  );

  it('is the same for clear glass in both schemes', () => {
    expect(GLASS_LOOKS.clear.dark.tone).toEqual(GLASS_LOOKS.clear.light.tone);
  });
});

describe('the lens of the glass types', () => {
  it('bends the sharper picture of regular glass less than clear glass does', () => {
    const clear = GLASS_LOOKS.clear.light.optics;
    const regular = GLASS_LOOKS.regular.light.optics;
    // On iOS a 64 pt pill of regular glass bends as clear glass of 44 pt does.
    const pill = fitOptics({ width: 300, height: 64 }, regular);
    const small = fitOptics({ width: 300, height: 44 }, clear);
    expect(Math.abs(pill.bezel - small.bezel)).toBeLessThan(1);
    expect(Math.abs(pill.depth - small.depth)).toBeLessThan(1);
    // A large sheet of either bends alike.
    expect(fitOptics({ width: 300, height: 300 }, regular)).toEqual({
      ...fitOptics({ width: 300, height: 300 }, clear),
      bezelShare: regular.bezelShare,
      fullSize: regular.fullSize,
    });
    expect(GLASS_LOOKS.regular.dark.optics).toEqual(regular);
  });
});

describe('toneFor', () => {
  const tone = GLASS_LOOKS.regular.dark.tone;
  const thin = GLASS_LOOKS.regular.dark.thinTone;

  it('dims less through thin dark glass, as iOS does', () => {
    // A white page of 215 behind dark regular glass reads 174 through a
    // button, 156 through glass 80 pt high and 127 through a sheet.
    const through = (side: number) =>
      Math.round(
        toneColor(toneFor(tone, thin, side), [
          215 / 255,
          215 / 255,
          215 / 255,
        ])[0] * 255
      );
    expect(Math.abs(through(44) - 174)).toBeLessThanOrEqual(2);
    expect(Math.abs(through(80) - 156)).toBeLessThanOrEqual(2);
    expect(Math.abs(through(100) - 133)).toBeLessThanOrEqual(2);
    expect(Math.abs(through(200) - 127)).toBeLessThanOrEqual(2);
  });

  it('is the tone itself where the glass is thick or the type does not dim', () => {
    expect(toneFor(tone, thin, 300)).toBe(tone);
    const clear = GLASS_LOOKS.clear.light;
    expect(toneFor(clear.tone, clear.thinTone, 20)).toBe(clear.tone);
    const light = GLASS_LOOKS.regular.light;
    expect(toneFor(light.tone, light.thinTone, 20)).toBe(light.tone);
  });
});

describe('toneSteps', () => {
  it('is one matrix for a tone that does not dim', () => {
    const tone = GLASS_LOOKS.clear.light.tone;
    const steps = toneSteps(tone);
    expect(steps.kind).toBe('matrix');
    if (steps.kind !== 'matrix') return;
    for (const colour of [rgb(0, 0, 0), rgb(200, 60, 60), rgb(20, 20, 60)]) {
      expect(levels(applyAffine(steps.affine, colour))).toEqual(
        levels(toneColor(tone, colour))
      );
    }
  });

  it('is the product of two pictures for a tone that dims', () => {
    const tone = GLASS_LOOKS.regular.dark.tone;
    const steps = toneSteps(tone);
    expect(steps.kind).toBe('product');
    if (steps.kind !== 'product') return;
    for (const colour of [
      rgb(0, 0, 0),
      rgb(255, 255, 255),
      rgb(0, 255, 0),
      rgb(255, 0, 128),
      rgb(150, 200, 255),
    ]) {
      // What the filter computes, with every picture kept between 0 and 1.
      const picture = applyAffine(steps.colour, colour);
      const through = applyAffine(steps.through, colour);
      const out = picture.map((value, index) =>
        Math.min(
          Math.max(
            2 * value * through[index]! - 0.5 * through[index]! + steps.lift,
            0
          ),
          1
        )
      ) as unknown as Rgb;
      expect(
        apart(levels(out), levels(toneColor(tone, colour)))
      ).toBeLessThanOrEqual(1);
    }
  });
});

describe('toneCss', () => {
  it('writes a tone as CSS filter functions with the same gain and lift', () => {
    const css = toneCss({ lift: 0.125, gain: 0.95, dim: 0, saturation: 1.11 });
    expect(css).toBe('saturate(1.11) contrast(0.792) brightness(1.2)');
    // brightness * contrast is the gain, brightness * (1 - contrast) / 2 the lift.
    expect(1.2 * 0.792).toBeCloseTo(0.95, 2);
    expect((1.2 * (1 - 0.792)) / 2).toBeCloseTo(0.125, 2);
  });

  it('takes the gain over a mid grey for a tone that dims', () => {
    expect(toneCss({ lift: 0.1, gain: 1, dim: 0.6, saturation: 1 })).toBe(
      toneCss({ lift: 0.1, gain: 0.7, dim: 0, saturation: 1 })
    );
  });
});

describe('blurFor', () => {
  const blur = { thin: 0.6, thick: 6, thinSize: 64, thickSize: 150 };

  it('is the thin blur up to the thin size and the thick one from the thick size', () => {
    expect(blurFor(blur, 0)).toBe(0.6);
    expect(blurFor(blur, 64)).toBe(0.6);
    expect(blurFor(blur, 150)).toBe(6);
    expect(blurFor(blur, 400)).toBe(6);
  });

  it('grows in between', () => {
    expect(blurFor(blur, 107)).toBe(3.3);
    expect(blurFor(blur, 100)).toBeGreaterThan(blurFor(blur, 80));
  });

  it('is one value when thin and thick are the same', () => {
    const same = { ...blur, thin: 1.2, thick: 1.2 };
    expect([blurFor(same, 10), blurFor(same, 500)]).toEqual([1.2, 1.2]);
  });
});

describe('thickness', () => {
  const sizes = { thinSize: 64, thickSize: 150 };

  it('is 0 for thin glass, 1 for thick glass and in between by the smaller side', () => {
    expect(thickness(sizes, 44)).toBe(0);
    expect(thickness(sizes, 64)).toBe(0);
    expect(thickness(sizes, 107)).toBe(0.5);
    expect(thickness(sizes, 150)).toBe(1);
    expect(thickness(sizes, 600)).toBe(1);
  });

  it('is 1 when thin and thick are one size', () => {
    expect(thickness({ thinSize: 80, thickSize: 80 }, 10)).toBe(1);
  });
});

describe('castCss', () => {
  const thin = { y: 3, blur: 8, alpha: 0.018 };
  const thick = { y: 8.5, blur: 34, alpha: 0.11 };

  it('is the shadow of thin glass, of thick glass, or one in between', () => {
    expect(castCss(thin, thick, 0)).toBe('0 3px 8px rgba(0, 0, 0, 0.018)');
    expect(castCss(thin, thick, 1)).toBe('0 8.5px 34px rgba(0, 0, 0, 0.11)');
    expect(castCss(thin, thick, 0.5)).toBe('0 5.8px 21px rgba(0, 0, 0, 0.064)');
    expect(castCss(thin, thick, 7)).toBe(castCss(thin, thick, 1));
  });

  it('is empty for glass that casts none', () => {
    const none = { y: 0, blur: 0, alpha: 0 };
    expect(castCss(none, none, 0.5)).toBe('');
  });
});

describe('the shadow of the glass types', () => {
  it('is the hairline alone for clear glass', () => {
    const look = GLASS_LOOKS.clear.light;
    expect(shadowFor(look, 300)).toBe(look.hairline);
  });

  it('grows with regular glass, as on iOS', () => {
    const look = GLASS_LOOKS.regular.light;
    const alphaOf = (css: string) => Number(/([\d.]+)\)$/.exec(css)![1]);
    const pill = shadowFor(look, 64);
    const card = shadowFor(look, 180);
    expect(pill.startsWith(look.hairline)).toBe(true);
    expect(alphaOf(card)).toBeGreaterThan(5 * alphaOf(pill));
    // Level with the bottom edge a CSS shadow shows the share of its
    // Gaussian that lies above its offset. iOS darkens white by 20 of 255
    // under a 180 pt card and by 3 under a 56 pt circle.
    const under = (cast: { y: number; blur: number; alpha: number }) => {
      const z = cast.y / (cast.blur / 2) / Math.SQRT2;
      // Within 2% of the error function for these small z.
      const erf = Math.tanh(1.2 * z);
      return 255 * cast.alpha * 0.5 * (1 + erf);
    };
    expect(Math.abs(under(look.cast.thick) - 20)).toBeLessThan(2.5);
    expect(Math.abs(under(look.cast.thin) - 3)).toBeLessThan(1);
    expect(under(GLASS_LOOKS.regular.dark.cast.thick)).toBeGreaterThan(
      1.3 * under(look.cast.thick)
    );
  });
});

describe('frostReach', () => {
  it('is two sigmas of the frost, and nothing without frost', () => {
    expect(frostReach({ share: 0.7, sigma: 16.5 })).toBe(33);
    expect(frostReach({ share: 0, sigma: 16.5 })).toBe(0);
    expect(frostReach({ share: 0.7, sigma: 0 })).toBe(0);
  });
});

describe('standInBlur', () => {
  it('is the blur itself for glass without frost', () => {
    expect(standInBlur(1.2, { share: 0, sigma: 0 })).toBe(1.2);
  });

  it('lies between the blur and the frost, by the share of the frost', () => {
    expect(standInBlur(0.6, { share: 0.7, sigma: 16.5 })).toBe(11.73);
    expect(standInBlur(6, { share: 0.7, sigma: 16.5 })).toBe(13.35);
  });
});

describe('shadedTint', () => {
  it('darkens a tint and keeps its hue', () => {
    const [red, green, blue] = levels(shadedTint(rgb(0, 122, 255), RULE));
    expect(red).toBe(0);
    expect(blue).toBeLessThan(170);
    expect(blue).toBeGreaterThan(140);
    expect(green! / blue!).toBeCloseTo(122 / 255, 1);
  });

  it('leaves white, black and every grey alone', () => {
    for (const grey of [0, 10, 128, 250, 255]) {
      expect(levels(shadedTint(rgb(grey, grey, grey), RULE))).toEqual([
        grey,
        grey,
        grey,
      ]);
    }
  });

  it('turns a pale tint into a vivid one, as iOS does', () => {
    // 255, 182, 193 reads 255, 18, 43 over dark glass on iOS.
    const [red, green, blue] = levels(shadedTint(rgb(255, 182, 193), RULE));
    expect(red).toBeGreaterThan(240);
    expect(green).toBeLessThan(70);
    expect(blue).toBeLessThan(100);
  });

  it('does nothing under a rule that does not shade', () => {
    const tint = rgb(0, 122, 255);
    expect(shadedTint(tint, { shade: 0, vivid: 1, keep: 0 })).toBe(tint);
  });
});

describe('tintAffine', () => {
  /** What iOS showed for a tint at a strength over glass of a grey level. */
  const seen = (
    tint: Rgb,
    strength: number,
    glass: number,
    expected: number[],
    tolerance: number
  ) => {
    const affine = tintAffine(tint, strength, RULE);
    const out = levels(applyAffine(affine, rgb(glass, glass, glass)));
    expect(apart(out, expected)).toBeLessThanOrEqual(tolerance);
  };

  it('blends the glass with a tint that is darker over darker glass', () => {
    const blue = rgb(0, 122, 255);
    seen(blue, 1, 59, [0, 77, 177], 14);
    seen(blue, 1, 154, [0, 99, 215], 10);
    seen(blue, 1, 255, [0, 122, 255], 1);
    seen(blue, 0.3, 59, [41, 64, 96], 6);
    seen(blue, 0.6, 154, [62, 121, 191], 8);
    const orange = rgb(255, 149, 0);
    seen(orange, 1, 59, [177, 97, 0], 14);
    seen(orange, 0.6, 59, [130, 82, 24], 10);
  });

  it('keeps white white and black black at full strength', () => {
    seen(rgb(255, 255, 255), 1, 59, [255, 255, 255], 0);
    seen(rgb(255, 255, 255), 0.3, 59, [118, 118, 118], 1);
    seen(rgb(0, 0, 0), 1, 154, [0, 0, 0], 0);
    seen(rgb(0, 0, 0), 0.6, 154, [62, 62, 62], 1);
  });

  it('follows other colours as well', () => {
    seen(rgb(52, 199, 89), 1, 59, [25, 135, 53], 12);
    seen(rgb(175, 82, 222), 1, 154, [147, 52, 196], 12);
    seen(rgb(102, 153, 204), 0.5, 59, [51, 78, 106], 8);
  });

  it('changes nothing at no strength', () => {
    const affine = tintAffine(rgb(0, 122, 255), 0, RULE);
    affine.forEach((cell, index) =>
      expect(cell).toBeCloseTo(IDENTITY[index]!, 10)
    );
  });

  it('is a plain blend under a rule that does not shade', () => {
    const affine = tintAffine(
      rgb(255, 59, 48),
      0.5,
      GLASS_LOOKS.regular.dark.tint
    );
    expect(levels(applyAffine(affine, rgb(56, 56, 56)))).toEqual([156, 58, 52]);
  });
});

describe('flatTint', () => {
  it('is the tint as it reads over glass of one brightness', () => {
    const tint = rgb(0, 122, 255);
    expect(flatTint(tint, RULE, 1)).toEqual([0, 122 / 255, 1]);
    expect(levels(flatTint(tint, RULE, 0))).toEqual(
      levels(shadedTint(tint, RULE))
    );
    const mid = levels(flatTint(tint, RULE));
    expect(mid[2]).toBeGreaterThan(levels(shadedTint(tint, RULE))[2]!);
    expect(mid[2]).toBeLessThan(255);
  });
});
