import { useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import { dom } from './glassDom.web';
import type { DomElement, DomPointerEvent } from './glassDom.web';
import { acquireLensFilter, askForDataImages } from './glassFilter.web';
import type { LensRadii, LensShape } from './glassLens';
import type { GlassLook } from './glassLook';
import { toneFor } from './glassTone';
import type { ColorAffine } from './glassTone';

const px = (value: string | undefined): number => {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * One computed corner radius ("12px", "50%", "12px 8px") in px for a box of
 * this size: across and down. A percentage is of the width across and of the
 * height down, so `50%` on a box that is not square is an arc of an ellipse.
 */
function cornerRadius(
  value: string | undefined,
  width: number,
  height: number
): [across: number, down: number] {
  const parts = (value ?? '').trim().split(/\s+/);
  const length = (part: string | undefined, side: number): number =>
    part && part.endsWith('%') ? (px(part) / 100) * side : px(part);
  return [length(parts[0], width), length(parts[1] ?? parts[0], height)];
}

/** The size and corners of a glass view as the browser laid it out. */
export interface GlassShape extends LensShape {
  /**
   * True when a corner is an arc of an ellipse, as `borderRadius: '50%'`
   * gives on a view that is not square. The lens follows circular corners
   * only, so such a view is drawn flat: blurred and toned inside the outline
   * CSS clips, with no lens.
   */
  elliptical: boolean;
}

function measure(element: DomElement): GlassShape | null {
  const width = element.clientWidth;
  const height = element.clientHeight;
  if (!(width >= 1) || !(height >= 1)) return null;
  const computed = dom.getComputedStyle?.(element);
  // The layers fill the padding box, whose corners are the border-box corners
  // less the border.
  let elliptical = false;
  const edge = (name: string): number => (computed ? px(computed[name]) : 0);
  // A radius in percent is a share of the border box, not of the padding box.
  const outerWidth = width + edge('borderLeftWidth') + edge('borderRightWidth');
  const outerHeight =
    height + edge('borderTopWidth') + edge('borderBottomWidth');
  const inner = (name: string, borderA: string, borderB: string): number => {
    if (!computed) return 0;
    const border = Math.max(edge(borderA), edge(borderB));
    const [across, down] = cornerRadius(
      computed[name],
      outerWidth,
      outerHeight
    );
    if (Math.abs(across - down) > 0.5) elliptical = true;
    return Math.max(Math.min(across, down) - border, 0);
  };
  const radii: LensRadii = [
    inner('borderTopLeftRadius', 'borderTopWidth', 'borderLeftWidth'),
    inner('borderTopRightRadius', 'borderTopWidth', 'borderRightWidth'),
    inner('borderBottomRightRadius', 'borderBottomWidth', 'borderRightWidth'),
    inner('borderBottomLeftRadius', 'borderBottomWidth', 'borderLeftWidth'),
  ];
  return { width, height, radii, elliptical };
}

const sameShape = (a: GlassShape | null, b: GlassShape | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.width === b.width &&
    a.height === b.height &&
    a.elliptical === b.elliptical &&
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
): GlassShape | null {
  const [shape, setShape] = useState<GlassShape | null>(null);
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

/** How long a glass keeps its size before its lens is made for that size. */
const LENS_REST_MS = 120;

/**
 * How far a side may be from the size the lens was made for, as a share of
 * that size, before the lens is made again without waiting: a pill that
 * grows fivefold would otherwise show its first map stretched fivefold.
 */
const LENS_STRETCH = 0.2;

const resizedFrom = (shape: LensShape, made: LensShape): boolean =>
  shape.width !== made.width || shape.height !== made.height;

const stretchedFrom = (shape: LensShape, made: LensShape): boolean =>
  Math.abs(shape.width - made.width) > LENS_STRETCH * made.width ||
  Math.abs(shape.height - made.height) > LENS_STRETCH * made.height;

/**
 * The id of the lens filter for `shape`, once it is in the page. Null while
 * there is no shape and where the page cannot draw one. The filter also
 * draws the glass's frost and tone and, when there is one, its tint. `pad` is
 * how far the layer the filter goes on reaches past the glass, and `frosted`
 * is false for a filter that leaves the frost out.
 *
 * A glass that is changing size keeps the filter it has until the size
 * rests, or is a fifth away from the size the filter was made for: the
 * filter stretches its map over the layer, which stands in well for the few
 * frames it takes, and a map and a filter for every step of a resize cost
 * far more than a frame on a large sheet.
 */
export function useLensFilter(
  shape: LensShape | null,
  look: GlassLook,
  tint: ColorAffine | null = null,
  pad = 0,
  frosted = true
): string | null {
  const [id, setId] = useState<string | null>(null);
  const [rested, setRested] = useState(shape);
  // A page that refuses `data:` images cannot load the lens map, so its glass
  // stays flat: blurred and toned, not bent.
  const [refused, setRefused] = useState(false);
  useEffect(
    () =>
      askForDataImages((allowed) => {
        if (!allowed) setRefused(true);
      }),
    []
  );
  useEffect(() => {
    if (shape === rested) return undefined;
    const held =
      !!shape &&
      !!rested &&
      resizedFrom(shape, rested) &&
      !stretchedFrom(shape, rested);
    if (!held) {
      setRested(shape);
      return undefined;
    }
    const timer = setTimeout(() => setRested(shape), LENS_REST_MS);
    return () => clearTimeout(timer);
  }, [shape, rested]);
  // The shape the filter is made for: the last one that rested while the
  // size is changing, and the shape itself otherwise, with no wait.
  const made =
    shape &&
    rested &&
    resizedFrom(shape, rested) &&
    !stretchedFrom(shape, rested)
      ? rested
      : shape;
  const { optics, dispersion } = look;
  const frost = frosted ? look.frost : null;
  const side = made ? Math.min(made.width, made.height) : 0;
  const tone = useMemo(
    () => toneFor(look.tone, look.thinTone, side),
    [look.tone, look.thinTone, side]
  );
  useEffect(() => {
    if (!made || refused) {
      setId(null);
      return undefined;
    }
    const handle = acquireLensFilter({
      shape: made,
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
  }, [made, refused, optics, dispersion, pad, frost, tone, tint]);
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
