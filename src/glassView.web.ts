import { useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import { dom } from './glassDom.web';
import type { DomElement, DomPointerEvent } from './glassDom.web';
import { acquireLensFilter } from './glassFilter.web';
import type { LensRadii, LensShape } from './glassLens';
import type { GlassLook } from './glassLook';
import { toneFor } from './glassTone';
import type { ColorAffine } from './glassTone';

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

/** How long a filter outlives the render that stopped using it. */
const FILTER_RELEASE_DELAY_MS = 250;

/**
 * The id of the lens filter for `shape`, once it is in the page. Null while
 * there is no shape and where the page cannot draw one. The filter also
 * draws the glass's frost and tone and, when there is one, its tint. `pad` is
 * how far the layer the filter goes on reaches past the glass, and `frosted`
 * is false for a filter that leaves the frost out.
 */
export function useLensFilter(
  shape: LensShape | null,
  look: GlassLook,
  tint: ColorAffine | null = null,
  pad = 0,
  frosted = true
): string | null {
  const [id, setId] = useState<string | null>(null);
  const { optics, dispersion } = look;
  const frost = frosted ? look.frost : null;
  const side = shape ? Math.min(shape.width, shape.height) : 0;
  const tone = useMemo(
    () => toneFor(look.tone, look.thinTone, side),
    [look.tone, look.thinTone, side]
  );
  useEffect(() => {
    if (!shape) {
      setId(null);
      return undefined;
    }
    const handle = acquireLensFilter({
      shape,
      optics,
      dispersion,
      pad,
      frost,
      tone,
      tint,
    });
    setId(handle ? handle.id : null);
    // The old filter stays in the page until the style that names the new one
    // has been painted, so a resizing glass never shows a frame without a lens.
    return () => {
      if (handle) setTimeout(handle.release, FILTER_RELEASE_DELAY_MS);
    };
  }, [shape, optics, dispersion, pad, frost, tone, tint]);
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
