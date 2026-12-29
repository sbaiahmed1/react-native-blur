/**
 * How the web Liquid Glass looks: every number the lens, the blur, the rim
 * light and the tint are drawn with. No DOM in here.
 */
import { GLASS_OPTICS } from './glassLens';
import type { LensOptics } from './glassLens';
import type { GlassType } from './ReactNativeLiquidGlassViewNativeComponent';
import type { MaterialScheme } from './materials';

/** How one glass type looks on the web. */
export interface GlassLook {
  /** Blur of the backdrop behind the glass, a Gaussian sigma in px. */
  blur: number;
  /** Saturation of the backdrop, 1 leaves it unchanged. */
  saturation: number;
  /** The glass's own colour over the backdrop, per colour scheme. */
  veil: Record<MaterialScheme, string>;
  /** How much further blue bends than red at the rim. */
  dispersion: number;
  /** The lens: how the rim bends the backdrop. */
  optics: LensOptics;
  /** The rim light, as inset CSS box shadows. */
  rim: string;
  /** The shadow the glass casts on what is under it, as CSS box shadows. */
  shadow: string;
  /** How strongly `glassTintColor` colours the glass at `glassOpacity` 1, 0 to 1. */
  tintStrength: number;
  /** How much the glass grows while it is pressed, as iOS and the Android view do. */
  pressScale: number;
  /** The light under the pointer while the glass is pressed, placed by `--rnblur-press-x` and `--rnblur-press-y`. */
  pressLight: string;
}

// A bright edge at the top left, a softer one at the bottom right.
const RIM =
  'inset 0 0 0 0.5px rgba(255, 255, 255, 0.28), ' +
  'inset 1px 1.5px 1px -0.5px rgba(255, 255, 255, 0.75), ' +
  'inset -1px -1.5px 1px -0.5px rgba(255, 255, 255, 0.4), ' +
  'inset 0 0 12px rgba(255, 255, 255, 0.1)';

const SHADOW = '0 8px 24px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.1)';

const PRESS_LIGHT =
  'radial-gradient(circle at var(--rnblur-press-x, 50%) var(--rnblur-press-y, 50%), rgba(255, 255, 255, 0.32), rgba(255, 255, 255, 0) 65%)';

/**
 * The two glass types. First values, set by eye and due to be fitted to iOS
 * captures. The objects are read on every render, so a fitting harness can
 * change a field and re-render.
 */
export const GLASS_LOOKS: Record<GlassType, GlassLook> = {
  clear: {
    blur: 2,
    saturation: 1.35,
    veil: { light: 'rgba(255, 255, 255, 0.05)', dark: 'rgba(0, 0, 0, 0.14)' },
    dispersion: 0.14,
    optics: { ...GLASS_OPTICS },
    rim: RIM,
    shadow: SHADOW,
    tintStrength: 0.55,
    pressScale: 1.02,
    pressLight: PRESS_LIGHT,
  },
  regular: {
    blur: 10,
    saturation: 1.8,
    veil: {
      light: 'rgba(255, 255, 255, 0.24)',
      dark: 'rgba(22, 22, 24, 0.42)',
    },
    dispersion: 0.14,
    optics: { ...GLASS_OPTICS },
    rim: RIM,
    shadow: SHADOW,
    tintStrength: 0.55,
    pressScale: 1.02,
    pressLight: PRESS_LIGHT,
  },
};
