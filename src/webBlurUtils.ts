import { useMemo, useSyncExternalStore } from 'react';
import { StyleSheet } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import type { MaterialToken } from './materials';
import {
  fadeAlpha,
  isHorizontalDirection,
  solveProgressiveStack,
} from './progressiveStack';
import type {
  MaskStop,
  ProgressiveEngine,
  ProgressiveStackOptions,
} from './progressiveStack';
import type {
  ProgressiveBlurDirection,
  ProgressiveBlurFadeCurve,
} from './ReactNativeProgressiveBlurViewNativeComponent';

export {
  fadeAlpha,
  PROGRESSIVE_MAX_LAYERS,
  PROGRESSIVE_SIGMA_PER_AMOUNT,
} from './progressiveStack';
export type {
  ProgressiveEngine,
  ProgressiveStackOptions,
} from './progressiveStack';

/**
 * ViewStyle extended with the web-only CSS properties the web implementations
 * rely on. react-native-web passes unknown style properties through to the DOM,
 * but RN's ViewStyle type does not declare them. Dynamic (inline) styles are
 * NOT auto-prefixed by react-native-web, so the Webkit twins must always be set
 * alongside the unprefixed properties.
 */
export type WebBlurStyle = ViewStyle & {
  backdropFilter?: string;
  WebkitBackdropFilter?: string;
  maskImage?: string;
  WebkitMaskImage?: string;
  backgroundImage?: string;
};

/** Stops per fade of the progressive tint, whose alpha follows the t^3 curve of the iOS blur mask. */
const TINT_STOPS = 9;

/** The progressive blurAmount at which the tint reaches full strength, so a view at 0 draws no tint. */
export const PROGRESSIVE_TINT_FULL_AMOUNT = 10;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/** How much of the progressive tint draws at `amount`: none at 0, all of it from `PROGRESSIVE_TINT_FULL_AMOUNT` and for NaN. */
export function progressiveTintScale(amount: number): number {
  if (Number.isNaN(amount)) return 1;
  return clamp(amount / PROGRESSIVE_TINT_FULL_AMOUNT, 0, 1);
}

/** Formats a number for CSS without float noise (2 decimals max). */
const cssNumber = (value: number): number => Number(value.toFixed(2));

let backdropFilterSupport: boolean | undefined;

/**
 * Feature-detects CSS backdrop-filter. Safe to call during server-side /
 * static rendering (Expo `web.output: "static"` renders in Node, where the
 * CSS API is absent) — it simply reports false there, leaving the tint-only
 * fallback styles. Memoized once the CSS API is available.
 */
export function supportsBackdropFilter(): boolean {
  if (backdropFilterSupport === undefined) {
    const css = (
      globalThis as {
        CSS?: { supports?: (property: string, value: string) => boolean };
      }
    ).CSS;
    if (typeof css?.supports !== 'function') return false;
    backdropFilterSupport =
      css.supports('backdrop-filter', 'blur(1px)') ||
      css.supports('-webkit-backdrop-filter', 'blur(1px)');
  }
  return backdropFilterSupport;
}

// Browser support does not change during a mounted component's lifetime.
const subscribeToBackdropSupport = () => () => {};
const serverBackdropSupport = () => false;

/** Keep server/hydration markup identical without delaying client-only mounts. */
export function useBackdropFilterSupport(): boolean {
  return useSyncExternalStore(
    subscribeToBackdropSupport,
    supportsBackdropFilter,
    serverBackdropSupport
  );
}

let progressiveEngineFound: ProgressiveEngine | undefined;

/**
 * The browser engine, for the stack of the progressive blur: the engines draw
 * stacked backdrop-filters differently (see progressiveStack.ts). Told apart by
 * what only one of them parses, and 'blink' where there is no CSS API.
 */
export function progressiveEngine(): ProgressiveEngine {
  if (progressiveEngineFound === undefined) {
    const css = (
      globalThis as {
        CSS?: { supports?: (property: string, value: string) => boolean };
      }
    ).CSS;
    if (typeof css?.supports !== 'function') return 'blink';
    progressiveEngineFound = css.supports('-moz-appearance', 'none')
      ? 'gecko'
      : css.supports('font', '-apple-system-body')
        ? 'webkit'
        : 'blink';
  }
  return progressiveEngineFound;
}

/** The device px per CSS px, 1 where there is no window. */
export function devicePixelRatio(): number {
  const ratio = (globalThis as { devicePixelRatio?: number }).devicePixelRatio;
  return typeof ratio === 'number' && ratio > 0 ? ratio : 1;
}

interface RatioMedia {
  addEventListener?(type: 'change', listener: () => void): void;
  removeEventListener?(type: 'change', listener: () => void): void;
}

/**
 * Hears when the device px per CSS px change: by a zoom, or on a window that
 * is moved to another screen. A media query on the ratio of now stops
 * matching then, and the next change needs a query on the new ratio.
 */
function subscribeToPixelRatio(listener: () => void): () => void {
  const page = globalThis as {
    matchMedia?: (query: string) => RatioMedia;
  };
  if (typeof page.matchMedia !== 'function') return () => {};
  let media: RatioMedia | null = null;
  const changed = (): void => {
    media?.removeEventListener?.('change', changed);
    watch();
    listener();
  };
  const watch = (): void => {
    media = page.matchMedia!(`(resolution: ${devicePixelRatio()}dppx)`);
    media.addEventListener?.('change', changed);
  };
  watch();
  return () => media?.removeEventListener?.('change', changed);
}

const serverPixelRatio = (): number => 1;

/** `devicePixelRatio()` that follows a zoom. It is 1 on the server and for the first client render. */
export function useDevicePixelRatio(): number {
  return useSyncExternalStore(
    subscribeToPixelRatio,
    devicePixelRatio,
    serverPixelRatio
  );
}

/** The fraction of the material a BlurView `blurAmount` draws, as iOS reads it: 0-100 maps to 0-1, NaN to 1. */
export function materialFraction(amount: number): number {
  if (Number.isNaN(amount)) return 1;
  return clamp(amount, 0, 100) / 100;
}

/** A token tint (`#RRGGBBAA`) as CSS `rgba()`, its alpha multiplied by `alphaScale`. */
export function tintRgba(tint: string, alphaScale = 1): string {
  const [r, g, b, a] = [1, 3, 5, 7].map((i) =>
    parseInt(tint.slice(i, i + 2), 16)
  ) as [number, number, number, number];
  const alpha = Number(((a / 255) * alphaScale).toFixed(3));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Builds the style for a uniform blur layer: the material at the fraction
 * `blurAmount` asks for, its tint as background and, when supported, its blur
 * and saturation as a backdrop filter. Without backdrop-filter support the
 * tint alone remains (graceful degradation, same strategy as expo-blur).
 */
export function blurLayerStyle(
  material: MaterialToken,
  blurAmount: number,
  hasBackdropFilter = supportsBackdropFilter()
): WebBlurStyle {
  const f = materialFraction(blurAmount);
  if (f === 0) return { backgroundColor: 'transparent' };
  const style: WebBlurStyle = { backgroundColor: tintRgba(material.tint, f) };
  if (hasBackdropFilter) {
    const radius = cssNumber(f * material.radius);
    const saturation = cssNumber(1 + f * (material.saturation - 1));
    const filter = `blur(${radius}px) saturate(${saturation})`;
    style.backdropFilter = filter;
    style.WebkitBackdropFilter = filter;
  }
  return style;
}

/** One layer of the stacked progressive blur. */
export interface ProgressiveLayer {
  /** The radius in px of each blur() function of the layer. */
  radius: number;
  /** The CSS backdrop-filter of the layer: one blur(), or a chain of them where one cannot blur enough. */
  filter: string;
  /** CSS mask limiting where this layer's blur is visible. */
  maskImage: string;
}

const pct = (value: number): string => `${cssNumber(value)}%`;

/** The gradient axis of an edge direction, pointing from the blurred edge to the clear one. */
const axisFor = (direction: ProgressiveBlurDirection): string => {
  switch (direction) {
    case 'blurredBottomClearTop':
      return 'to top';
    case 'blurredLeftToClearRight':
      return 'to right';
    case 'blurredRightToClearLeft':
      return 'to left';
    default:
      return 'to bottom';
  }
};

/** The CSS mask of a layer: its stops along the view, from the top or the left. */
const maskImageFor = (
  direction: ProgressiveBlurDirection,
  stops: readonly MaskStop[]
): string => {
  const axis = isHorizontalDirection(direction) ? 'to right' : 'to bottom';
  const list = stops.map(
    ([position, alpha]) =>
      `rgba(0, 0, 0, ${Number(alpha.toFixed(3))}) ${pct(position * 100)}`
  );
  // A gradient needs two stops, and a layer that shows everywhere has one alpha.
  if (list.length === 1) list.push(list[0] as string);
  return `linear-gradient(${axis}, ${list.join(', ')})`;
};

/**
 * Computes the stacked layers for a progressive blur, weakest first: every
 * layer covers the fully blurred part and blurs what the layers under it
 * drew, so the radii compound, and each layer's mask sets how much of its
 * level shows along the fade. Stacked, they draw the sigma iOS draws at each
 * point: `PROGRESSIVE_SIGMA_PER_AMOUNT` px per unit of `blurAmount` times the
 * iOS mask, with no cap. `fadeCurve` 'smooth' follows the smoothstep.
 *
 * `options` name the length of the view along the fade in px, the browser
 * engine and the device px per CSS px. The stack is right for one engine at
 * one length: see solveProgressiveStack.
 */
export function getProgressiveLayers(
  direction: ProgressiveBlurDirection,
  startOffset: number,
  blurAmount: number,
  fadeCurve: ProgressiveBlurFadeCurve = 'easeIn',
  options: ProgressiveStackOptions = {}
): ProgressiveLayer[] {
  return solveProgressiveStack(
    direction,
    startOffset,
    blurAmount,
    fadeCurve,
    options
  ).map((layer) => {
    const radius = cssNumber(layer.radius);
    return {
      radius,
      filter: new Array<string>(layer.repeat)
        .fill(`blur(${radius}px)`)
        .join(' '),
      maskImage: maskImageFor(direction, layer.stops),
    };
  });
}

/**
 * Gradient for the tint layer of a progressive blur: the token `tint`
 * (`#RRGGBBAA`) at full strength over the blurred plateau, its alpha falling
 * as (1 - u)^3 across each fade, the t^3 curve of the iOS blur mask read from
 * the blurred side. `fadeCurve` 'smooth' uses the smoothstep instead.
 */
export function getProgressiveTintGradient(
  direction: ProgressiveBlurDirection,
  startOffset: number,
  tint: string,
  alphaScale = 1,
  fadeCurve: ProgressiveBlurFadeCurve = 'easeIn'
): string {
  const s = clamp(startOffset, 0, 1);
  // One fade from `from` (u = 0) to `to` (u = 1), with the alpha rising when `rising`.
  const fade = (from: number, to: number, rising: boolean): string[] =>
    Array.from({ length: TINT_STOPS }, (_, i) => {
      const u = i / (TINT_STOPS - 1);
      const t = rising ? u : 1 - u;
      return `${tintRgba(tint, alphaScale * fadeAlpha(fadeCurve, t))} ${pct(from + (to - from) * u)}`;
    });

  if (
    direction === 'blurredCenterClearTopAndBottom' ||
    direction === 'blurredTopAndBottomClearCenter'
  ) {
    // Same geometry as the center masks: a 20% fade after an inset of `startOffset` (clamped to 0.3) at each edge.
    const center = direction === 'blurredCenterClearTopAndBottom';
    const inset = Math.min(s, 0.3) * 100;
    const stops = [
      ...fade(inset, inset + 20, center),
      ...fade(80 - inset, 100 - inset, !center),
    ];
    return `linear-gradient(to bottom, ${stops.join(', ')})`;
  }

  const stops = fade(s * 100, 100, false);
  return `linear-gradient(${axisFor(direction)}, ${stops.join(', ')})`;
}

const CORNER_RADIUS_KEYS = [
  'borderRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'borderTopStartRadius',
  'borderTopEndRadius',
  'borderBottomStartRadius',
  'borderBottomEndRadius',
  'borderStartStartRadius',
  'borderStartEndRadius',
  'borderEndStartRadius',
  'borderEndEndRadius',
] as const;

/** The container's corner radii, so each absolute layer clips its backdrop to the same rounded shape. */
export function useCornerRadii(style: StyleProp<ViewStyle>): ViewStyle {
  const flat = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const key = JSON.stringify(CORNER_RADIUS_KEYS.map((name) => flat[name]));
  return useMemo(() => {
    const values = JSON.parse(key) as Array<ViewStyle['borderRadius'] | null>;
    const radii: Record<string, ViewStyle['borderRadius']> = {};
    CORNER_RADIUS_KEYS.forEach((name, index) => {
      const value = values[index];
      if (value != null) radii[name] = value;
    });
    return radii as ViewStyle;
  }, [key]);
}
