import { GLASS_LOOKS } from '../glassLook';
import { cssColor, readTint, sameTint } from '../glassTint.web';
import { tintAffine } from '../glassTone';

const RULE = GLASS_LOOKS.clear.light.tint;
const page = globalThis as { document?: unknown };

afterEach(() => {
  delete page.document;
});

describe('cssColor', () => {
  it('reads the colours it can without a page', () => {
    expect(cssColor('#007AFF')).toEqual([0, 122, 255, 1]);
    expect(cssColor('rgba(10, 20, 30, 0.5)')).toEqual([10, 20, 30, 0.5]);
  });

  it('does not know a named colour without a canvas', () => {
    expect(cssColor('rebeccapurple')).toBeNull();
  });

  it('asks a canvas for the colours CSS knows by name', () => {
    let fill = '';
    page.document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          get fillStyle() {
            return fill;
          },
          // A canvas keeps the old fill style when it is given nonsense.
          set fillStyle(value: string) {
            if (value !== 'no-such-colour') fill = value;
          },
          clearRect() {},
          fillRect() {},
          getImageData: () => ({ data: [255, 99, 71, 128] }),
        }),
      }),
    };
    expect(cssColor('tomato')).toEqual([255, 99, 71, 128 / 255]);
    expect(cssColor('no-such-colour')).toBeNull();
  });
});

describe('readTint', () => {
  it('is nothing for no tint', () => {
    for (const none of [undefined, null, '', 'clear', ' Transparent ', 42]) {
      expect(readTint(none, 1, RULE)).toBeNull();
    }
  });

  it('is nothing at no opacity and for a tint with no alpha', () => {
    expect(readTint('#007AFF', 0, RULE)).toBeNull();
    expect(readTint('#007AFF00', 1, RULE)).toBeNull();
  });

  it('multiplies the opacity by the alpha of the colour', () => {
    const tint = readTint('rgba(0, 122, 255, 0.5)', 0.6, RULE)!;
    expect(tint.strength).toBeCloseTo(0.3, 10);
    expect(tint.rgb).toEqual([0, 122 / 255, 1]);
    expect(tint.affine).toEqual(tintAffine(tint.rgb, 0.3, RULE));
  });

  it('clamps the opacity', () => {
    expect(readTint('#007AFF', 4, RULE)!.strength).toBe(1);
    expect(readTint('#007AFF', -1, RULE)).toBeNull();
  });

  it('has a flat colour between the tint and its darkest shade', () => {
    const { flat } = readTint('#007AFF', 0.8, RULE)!;
    expect(flat[0]).toBe(0);
    expect(flat[2]).toBeLessThan(255);
    expect(flat[2]).toBeGreaterThan(150);
    expect(flat[3]).toBe(0.8);
  });
});

describe('sameTint', () => {
  it('compares the colour and the strength', () => {
    const blue = readTint('#007AFF', 1, RULE);
    expect(sameTint(blue, readTint('rgb(0, 122, 255)', 1, RULE))).toBe(true);
    expect(sameTint(blue, readTint('#007AFF', 0.5, RULE))).toBe(false);
    expect(sameTint(blue, readTint('#0079FF', 1, RULE))).toBe(false);
    expect(sameTint(blue, null)).toBe(false);
    expect(sameTint(null, null)).toBe(true);
  });
});

describe('cssOnlyTint', () => {
  const { cssOnlyTint } = require('../glassTint.web');

  it('is a colour that only CSS can read where it is used', () => {
    expect(cssOnlyTint('var(--brand)')).toBe('var(--brand)');
    expect(cssOnlyTint('color-mix(in srgb, var(--a), white)')).toBe(
      'color-mix(in srgb, var(--a), white)'
    );
  });

  it('is nothing for no tint and for a tint the lens filter takes', () => {
    expect(cssOnlyTint(undefined)).toBeNull();
    expect(cssOnlyTint('clear')).toBeNull();
    expect(cssOnlyTint(' Transparent ')).toBeNull();
    expect(cssOnlyTint('#0A84FF')).toBeNull();
    expect(cssOnlyTint('rgba(10, 132, 255, 0.5)')).toBeNull();
    expect(cssOnlyTint(0xff0000ff)).toBeNull();
  });
});
