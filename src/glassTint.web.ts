/**
 * `glassTintColor` on the web: any CSS colour read as numbers, and made ready
 * for the lens filter and for a flat layer.
 */
import { dom } from './glassDom.web';
import type { DomCanvas } from './glassDom.web';
import { flatTint, tintAffine } from './glassTone';
import type { ColorAffine, GlassTintRule, Rgb } from './glassTone';
import { parseColor } from './glassUnion';
import type { UnionColor } from './glassUnion';

let scratch: DomCanvas | null = null;
const colours = new Map<string, UnionColor | null>();

/** Any CSS colour as numbers, or null when the browser does not know it. */
export function cssColor(css: string): UnionColor | null {
  const known = colours.get(css);
  if (known !== undefined) return known;
  let colour = parseColor(css);
  if (!colour && dom.document) {
    scratch ??= dom.document.createElement('canvas');
    const context = scratch.getContext('2d', { willReadFrequently: true });
    if (context) {
      scratch.width = 1;
      scratch.height = 1;
      // An unknown colour leaves the fill style as it was.
      context.fillStyle = '#010203';
      context.fillStyle = css;
      if (context.fillStyle !== '#010203') {
        context.clearRect(0, 0, 1, 1);
        context.fillRect(0, 0, 1, 1);
        const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
        colour = [red ?? 0, green ?? 0, blue ?? 0, (alpha ?? 0) / 255];
      }
    }
  }
  if (colours.size > 256) colours.clear();
  colours.set(css, colour);
  return colour;
}

/** A `glassTintColor` ready to draw. */
export interface GlassTint {
  /** The tint's colour, each channel from 0 to 1. */
  rgb: Rgb;
  /** How strongly it colours the glass: its own alpha times `glassOpacity`, 0 to 1. */
  strength: number;
  /** What it does to the colour of the glass, for the lens filter. */
  affine: ColorAffine;
  /** Its colour as a flat layer, for glass the filter does not tint. */
  flat: UnionColor;
}

const isClearTint = (tint: string): boolean => {
  const name = tint.trim().toLowerCase();
  return name === '' || name === 'clear' || name === 'transparent';
};

/**
 * Reads `glassTintColor` and `glassOpacity` as the glass draws them. Null for
 * no tint, a tint with no strength and a colour the browser does not know.
 */
export function readTint(
  tintColor: unknown,
  opacity: number,
  rule: GlassTintRule
): GlassTint | null {
  if (typeof tintColor !== 'string' || isClearTint(tintColor)) return null;
  const colour = cssColor(tintColor);
  if (!colour) return null;
  const strength =
    Math.min(Math.max(opacity, 0), 1) * Math.min(Math.max(colour[3], 0), 1);
  if (!(strength > 0)) return null;
  const rgb: Rgb = [colour[0] / 255, colour[1] / 255, colour[2] / 255];
  const flat = flatTint(rgb, rule);
  return {
    rgb,
    strength,
    affine: tintAffine(rgb, strength, rule),
    flat: [
      Math.round(flat[0] * 255),
      Math.round(flat[1] * 255),
      Math.round(flat[2] * 255),
      strength,
    ],
  };
}

/**
 * A tint the lens filter cannot take: a colour that only CSS can read, where
 * it is used, such as `var(--brand)`. The filter needs numbers, so the glass
 * draws such a tint as a flat layer, the way the blur fallback hands any
 * colour that is not a hex colour to CSS. Null for no tint, and for a tint
 * `readTint` reads.
 */
export function cssOnlyTint(tintColor: unknown): string | null {
  if (typeof tintColor !== 'string' || isClearTint(tintColor)) return null;
  return cssColor(tintColor) ? null : tintColor;
}

/** Whether two tints draw alike. */
export const sameTint = (a: GlassTint | null, b: GlassTint | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.strength === b.strength &&
    a.rgb.every((channel, index) => channel === b.rgb[index]));
