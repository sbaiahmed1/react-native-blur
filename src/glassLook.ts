/**
 * How the web Liquid Glass looks: every number the lens, the blur, the colour,
 * the rim light, the shadow and the tint are drawn with. No DOM in here.
 *
 * The values are fitted to UIGlassEffect on the iOS 27.3 simulator: measured
 * on probe scenes (flat colours, colour patches and ramps behind the glass),
 * then tuned against captures of the example app. The harness that did it
 * is in the history of pull request #279.
 */
import { GLASS_OPTICS } from './glassLens';
import type { LensOptics } from './glassLens';
import { castCss, thickness } from './glassTone';
import type {
  GlassBlur,
  GlassCast,
  GlassFrost,
  GlassThinTone,
  GlassTintRule,
  GlassTone,
} from './glassTone';
import type { GlassType } from './ReactNativeLiquidGlassViewNativeComponent';
import type { MaterialScheme } from './materials';

/** How one glass type looks on the web in one colour scheme. */
export interface GlassLook {
  /**
   * Blur of the backdrop behind the glass. The lens bends the blurred
   * backdrop, as on iOS.
   */
  blur: GlassBlur;
  /** The far more blurred picture of the backdrop that the glass mixes in. */
  frost: GlassFrost;
  /** What the glass does to the colours behind it, where the glass is thick. */
  tone: GlassTone;
  /** How much less of that thin glass dims (`toneFor`). */
  thinTone: GlassThinTone;
  /**
   * How much further blue bends than red at the rim. iOS shows no colour
   * fringe, so both types have 0, which draws the lens in one pass.
   */
  dispersion: number;
  /** The lens: how the rim bends the backdrop. */
  optics: LensOptics;
  /**
   * The rim light, as inset CSS box shadows. iOS lights the top and the
   * bottom edge alike and leaves the sides dark, so the shadows are moved
   * along y only.
   */
  rim: string;
  /**
   * The dark hairline iOS draws just outside the left and right edges of the
   * glass, as CSS box shadows.
   */
  hairline: string;
  /**
   * The shadow the glass casts, for thin and for thick glass (the sizes of
   * `blur`). Thin glass lies closer to what is under it: on iOS a 56 pt
   * circle darkens a white page by 1% under its bottom edge, a 180 pt card
   * by 8%, with a far wider shadow.
   */
  cast: { thin: GlassCast; thick: GlassCast };
  /** How `glassTintColor` colours the glass. */
  tint: GlassTintRule;
  /** How much the glass grows while it is pressed, as iOS and the Android view do. */
  pressScale: number;
  /** The light under the pointer while the glass is pressed, placed by `--rnblur-press-x` and `--rnblur-press-y`. */
  pressLight: string;
}

const white = (alpha: number): string => `rgba(255, 255, 255, ${alpha})`;
const black = (alpha: number): string => `rgba(0, 0, 0, ${alpha})`;

/**
 * The rim light: a bright line a px wide along the top and the bottom edge,
 * brightest in its outer half, over a glow that fades toward the inside.
 * `glow` is how far in the glow reaches, in px.
 */
const rim = (edge: number, line: number, glow: number, reach: number): string =>
  [1, -1]
    .map(
      (side) =>
        `inset 0 ${side * 0.5}px 0 0 ${white(edge)}, ` +
        `inset 0 ${side}px 0 0 ${white(line)}, ` +
        // The negative spread keeps the glow off the left and right edges.
        `inset 0 ${side * (reach + 1)}px ${reach}px ${-reach}px ${white(glow)}`
    )
    .join(', ');

/** The dark hairline along the left and right edges, half a px wide. */
const hairline = (alpha: number): string =>
  `0.5px 0 0 0 ${black(alpha)}, -0.5px 0 0 0 ${black(alpha)}`;

const PRESS_LIGHT =
  'radial-gradient(circle at var(--rnblur-press-x, 50%) var(--rnblur-press-y, 50%), rgba(255, 255, 255, 0.32), rgba(255, 255, 255, 0) 65%)';

const NO_CAST: GlassCast = { y: 0, blur: 0, alpha: 0 };

/**
 * Clear glass. iOS draws it the same in both colour schemes: a sharp picture
 * of the backdrop (a blur of about 1.2 pt at every size) that is lifted, not
 * veiled: black reads 32 of 255, mid grey 154, and anything above 234 white.
 * No shadow.
 */
const CLEAR: GlassLook = {
  blur: { thin: 1.2, thick: 1.2, thinSize: 64, thickSize: 150 },
  frost: { share: 0, sigma: 0 },
  tone: { lift: 0.1253, gain: 0.9557, dim: 0, saturation: 1.11 },
  thinTone: { dim: 0, thinSize: 64, thickSize: 105 },
  dispersion: 0,
  optics: { ...GLASS_OPTICS },
  rim: rim(0.37, 0.18, 0.26, 5),
  hairline: hairline(0.3),
  cast: { thin: NO_CAST, thick: NO_CAST },
  tint: { shade: 0.47, vivid: 1.1, keep: 0.11 },
  pressScale: 1.02,
  pressLight: PRESS_LIGHT,
};

/**
 * Regular glass in the light scheme: frosted, under a heavy white veil with
 * the colours boosted (black reads 134 of 255, mid grey 198), with a soft
 * shadow that falls downward.
 *
 * The frost is two pictures of the backdrop at once. Behind a step edge iOS
 * shows 0.7 of a blur of 17 pt and 0.3 of a sharper picture, whose own blur
 * grows with the glass: 0.6 pt up to 64 pt of height, 2.9 pt at 100 pt, about
 * 6 pt from 150 pt on. So text stays readable through a regular tab bar and
 * is gone behind a regular sheet.
 */
const REGULAR_LIGHT: GlassLook = {
  ...CLEAR,
  // The sharper picture of regular glass is bent less than clear glass of
  // the same size: a 64 pt pill bends it as clear glass of 44 pt does. Grid
  // lines behind it show 12.5 pt inside its edge where clear glass shows
  // nothing nearer than 15.5 pt.
  optics: { ...GLASS_OPTICS, bezelShare: 0.22, fullSize: 134 },
  blur: { thin: 0.6, thick: 6, thinSize: 64, thickSize: 150 },
  frost: { share: 0.7, sigma: 17 },
  tone: { lift: 0.5335, gain: 0.4768, dim: 0, saturation: 1.937 },
  rim: `${rim(0.12, 0.18, 0.17, 3.5)}, inset 0 6px 14px ${black(0.04)}`,
  hairline: `${hairline(0.2)}, 0 0 0 0.5px ${black(0.12)}`,
  cast: {
    thin: { y: 3, blur: 8, alpha: 0.018 },
    thick: { y: 8.5, blur: 34, alpha: 0.11 },
  },
};

/**
 * Regular glass in the dark scheme: nearly the same frost (0.35 of the sharper
 * picture), lifted like clear glass, but dimmed where the backdrop is bright,
 * so it reads 119 of 255 over mid grey and only 128 over white. A tint keeps
 * its own colour on it, and its shadow is half as dark again.
 */
const REGULAR_DARK: GlassLook = {
  ...CLEAR,
  optics: REGULAR_LIGHT.optics,
  blur: REGULAR_LIGHT.blur,
  frost: { share: 0.65, sigma: 16 },
  // Flat patches behind glass 100 pt high give a dim of 0.574. A step from
  // dark to bright behind glass of 20 to 300 pt gives the rest: 0.35 up to
  // 64 pt, 0.45 at 80, 0.52 at 90, 0.58 at 100 and 0.61 from 120 on.
  tone: { lift: 0.1251, gain: 0.9579, dim: 0.605, saturation: 1.397 },
  thinTone: { dim: 0.352, thinSize: 64, thickSize: 105 },
  rim: rim(0.14, 0.13, 0.11, 4),
  hairline: hairline(0.7),
  cast: {
    thin: { y: 3, blur: 8, alpha: 0.018 },
    thick: { y: 9, blur: 36, alpha: 0.18 },
  },
  tint: { shade: 0, vivid: 1, keep: 0 },
};

/**
 * The glass types in each colour scheme. The objects are read on every
 * render, so a fitting harness can change a field and re-render.
 */
export const GLASS_LOOKS: Record<
  GlassType,
  Record<MaterialScheme, GlassLook>
> = {
  clear: { light: CLEAR, dark: { ...CLEAR } },
  regular: { light: REGULAR_LIGHT, dark: REGULAR_DARK },
};

/**
 * What a piece of glass draws around itself, as CSS box shadows: its hairline
 * and the shadow it casts. `side` is its smaller side in px.
 */
export function shadowFor(look: GlassLook, side: number): string {
  const cast = castCss(
    look.cast.thin,
    look.cast.thick,
    thickness(look.blur, side)
  );
  return cast ? `${look.hairline}, ${cast}` : look.hairline;
}
