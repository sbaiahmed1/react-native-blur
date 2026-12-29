import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { dom } from './glassDom.web';
import type { DomElement, DomPointerEvent } from './glassDom.web';
import { acquireLensFilter } from './glassFilter.web';
import { GLASS_OPTICS } from './glassLens';
import type { LensOptics, LensRadii, LensShape } from './glassLens';
import type { GlassType } from './ReactNativeLiquidGlassViewNativeComponent';
import type { MaterialScheme } from './materials';

/** How one glass type looks on the web, apart from its lens. */
export interface GlassLook {
  /** Blur of the backdrop behind the glass, a Gaussian sigma in px. */
  blur: number;
  /** Saturation of the backdrop, 1 leaves it unchanged. */
  saturation: number;
  /** The glass's own colour over the backdrop, per colour scheme. */
  veil: Record<MaterialScheme, string>;
  /** How much further blue bends than red at the rim. */
  dispersion: number;
  optics: LensOptics;
}

/** The two glass types. First values, set by eye against iOS 26 and due to be fitted to captures. */
export const GLASS_LOOKS: Record<GlassType, GlassLook> = {
  clear: {
    blur: 2,
    saturation: 1.35,
    veil: { light: 'rgba(255, 255, 255, 0.05)', dark: 'rgba(0, 0, 0, 0.14)' },
    dispersion: 0.14,
    optics: GLASS_OPTICS,
  },
  regular: {
    blur: 10,
    saturation: 1.8,
    veil: {
      light: 'rgba(255, 255, 255, 0.24)',
      dark: 'rgba(22, 22, 24, 0.42)',
    },
    dispersion: 0.14,
    optics: GLASS_OPTICS,
  },
};

/** The rim light of the glass: a bright edge at the top left, a softer one at the bottom right. */
export const GLASS_RIM_SHADOW =
  'inset 0 0 0 0.5px rgba(255, 255, 255, 0.28), ' +
  'inset 1px 1.5px 1px -0.5px rgba(255, 255, 255, 0.75), ' +
  'inset -1px -1.5px 1px -0.5px rgba(255, 255, 255, 0.4), ' +
  'inset 0 0 12px rgba(255, 255, 255, 0.1)';

/** The shadow the glass casts on what is under it. */
export const GLASS_DROP_SHADOW =
  '0 8px 24px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.1)';

/** How much the glass grows while it is pressed, as iOS and the Android view do. */
export const GLASS_PRESS_SCALE = 1.02;

const px = (value: string | undefined): number => {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
};

/** One computed corner radius ("12px", "50%", "12px 8px") in px for a box of this size. */
function cornerRadius(
  value: string | undefined,
  width: number,
  height: number
) {
  const first = (value ?? '').trim().split(/\s+/)[0] ?? '';
  if (first.endsWith('%')) return (px(first) / 100) * Math.min(width, height);
  return px(first);
}

function measure(element: DomElement): LensShape | null {
  const width = element.clientWidth;
  const height = element.clientHeight;
  if (!(width >= 1) || !(height >= 1)) return null;
  const computed = dom.getComputedStyle?.(element);
  // The layers fill the padding box, whose corners are the border-box corners
  // less the border.
  const inner = (name: string, borderA: string, borderB: string): number => {
    if (!computed) return 0;
    const border = Math.max(px(computed[borderA]), px(computed[borderB]));
    return Math.max(cornerRadius(computed[name], width, height) - border, 0);
  };
  const radii: LensRadii = [
    inner('borderTopLeftRadius', 'borderTopWidth', 'borderLeftWidth'),
    inner('borderTopRightRadius', 'borderTopWidth', 'borderRightWidth'),
    inner('borderBottomRightRadius', 'borderBottomWidth', 'borderRightWidth'),
    inner('borderBottomLeftRadius', 'borderBottomWidth', 'borderLeftWidth'),
  ];
  return { width, height, radii };
}

const sameShape = (a: LensShape | null, b: LensShape | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.width === b.width &&
    a.height === b.height &&
    a.radii.every((radius, index) => radius === b.radii[index]));

/**
 * The size and corner radii of the glass as the browser laid it out, kept up
 * to date. Null until the first measurement, when `enabled` is false, and
 * during server-side rendering. `radiiKey` changes when the style's corner
 * radii do, since those do not resize the element.
 */
export function useGlassShape(
  ref: RefObject<unknown>,
  enabled: boolean,
  radiiKey: string
): LensShape | null {
  const [shape, setShape] = useState<LensShape | null>(null);
  useEffect(() => {
    const element = ref.current as DomElement | null;
    const Observer = dom.ResizeObserver;
    if (!enabled || !element || typeof Observer !== 'function') {
      setShape(null);
      return undefined;
    }
    const update = () => {
      const next = measure(element);
      setShape((current) => (sameShape(current, next) ? current : next));
    };
    update();
    const observer = new Observer(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, enabled, radiiKey]);
  return shape;
}

/**
 * The id of the lens filter for `shape`, once it is in the page. Null while
 * there is no shape and where the page cannot draw one.
 */
export function useLensFilter(
  shape: LensShape | null,
  look: GlassLook
): string | null {
  const [id, setId] = useState<string | null>(null);
  const { optics, dispersion } = look;
  useEffect(() => {
    if (!shape) {
      setId(null);
      return undefined;
    }
    const handle = acquireLensFilter({ shape, optics, dispersion });
    setId(handle ? handle.id : null);
    return () => handle?.release();
  }, [shape, optics, dispersion]);
  return id;
}

/**
 * Whether the glass is being pressed. While it is, the pointer's place in the
 * glass is kept in `--rnblur-press-x` and `--rnblur-press-y` on the element,
 * so the press light follows it without a render per move.
 */
export function useGlassPress(
  ref: RefObject<unknown>,
  enabled: boolean
): boolean {
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    const element = ref.current as DomElement | null;
    if (
      !enabled ||
      !element ||
      typeof element.addEventListener !== 'function'
    ) {
      setPressed(false);
      return undefined;
    }
    let down = false;
    const place = (event: DomPointerEvent) => {
      const rect = element.getBoundingClientRect();
      element.style.setProperty(
        '--rnblur-press-x',
        `${(event.clientX - rect.left).toFixed(1)}px`
      );
      element.style.setProperty(
        '--rnblur-press-y',
        `${(event.clientY - rect.top).toFixed(1)}px`
      );
    };
    const onDown = (event: DomPointerEvent) => {
      down = true;
      place(event);
      setPressed(true);
    };
    const onMove = (event: DomPointerEvent) => {
      if (down) place(event);
    };
    const onUp = () => {
      down = false;
      setPressed(false);
    };
    element.addEventListener('pointerdown', onDown, { passive: true });
    element.addEventListener('pointermove', onMove, { passive: true });
    element.addEventListener('pointerup', onUp);
    element.addEventListener('pointercancel', onUp);
    element.addEventListener('pointerleave', onUp);
    return () => {
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
      element.removeEventListener('pointercancel', onUp);
      element.removeEventListener('pointerleave', onUp);
    };
  }, [ref, enabled]);
  return pressed;
}
