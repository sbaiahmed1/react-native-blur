import { useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import { dom, turnedOnPage, turnsBox } from './glassDom.web';
import type {
  DomElement,
  DomMutationObserver,
  DomMutationRecord,
  DomPointerEvent,
} from './glassDom.web';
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
  /**
   * True when a transform turns or skews the view: its own, or that of
   * anything it is in. The browser runs the lens filter over an upright box,
   * which a turned view is not, so such a view is drawn flat as well.
   */
  turned: boolean;
}

/** The events that tell a transition or an animation started or stopped. */
const MOTION_EVENTS = [
  'transitionrun',
  'transitionend',
  'transitioncancel',
  'animationstart',
  'animationend',
  'animationcancel',
] as const;

/** What is known of something a glass view is in: whether its own transform turns it, and which views to tell. */
interface Above {
  turns: boolean;
  views: Set<() => void>;
}

// One observer for every glass view on the page. A style written on an
// element that many views are in costs one look at that element, and the
// views are only told when the write turned it or set it upright: a transform
// that moves or scales, written on every frame, tells nobody.
const aboves = new Map<DomElement, Above>();
let aboveObserver: DomMutationObserver | null = null;

const ABOVE_OPTIONS = {
  attributes: true,
  attributeFilter: ['style', 'class'],
};

const turnsNow = (element: DomElement): boolean =>
  turnsBox(dom.getComputedStyle?.(element).transform);

/**
 * Reads again whether `root` and everything under it that a view is in turn
 * their boxes. For when their transforms may have changed by another way
 * than a style of their own: a rule that a new class above them makes match,
 * or a transition that ran.
 */
function rereadAbove(root: DomElement): void {
  for (const [node, above] of aboves) {
    if (node === root || root.contains(node)) above.turns = turnsNow(node);
  }
}

/** Takes in the styles and classes that were written on what the views are in. */
function heardAbove(records: ReadonlyArray<DomMutationRecord> = []): void {
  const told = new Set<() => void>();
  for (const record of records) {
    const target = record.target;
    const above = target ? aboves.get(target) : undefined;
    if (!target || !above) continue;
    if (record.attributeName === 'class') {
      // A class can make a rule match further down: for something under the
      // element, or for a view itself. Every view under it is measured again.
      // Classes are not written on every frame.
      rereadAbove(target);
      for (const view of above.views) told.add(view);
      continue;
    }
    const turns = turnsNow(target);
    if (turns === above.turns) continue;
    above.turns = turns;
    for (const view of above.views) told.add(view);
  }
  for (const view of told) view();
}

/**
 * Calls `changed` when a style or a class written on anything `element` is
 * in may have turned the element or set it upright. Returns what stops it.
 */
function watchAbove(element: DomElement, changed: () => void): () => void {
  const Mutation = dom.MutationObserver;
  if (!Mutation) return () => {};
  aboveObserver ??= new Mutation(heardAbove);
  const chain: DomElement[] = [];
  for (
    let node = element.parentNode;
    node && (node.nodeType === undefined || node.nodeType === 1);
    node = node.parentNode
  ) {
    chain.push(node);
    let above = aboves.get(node);
    if (!above) {
      above = { turns: turnsNow(node), views: new Set() };
      aboves.set(node, above);
      aboveObserver.observe(node, ABOVE_OPTIONS);
    }
    above.views.add(changed);
  }
  return () => {
    let dropped = false;
    for (const node of chain) {
      const above = aboves.get(node);
      if (!above) continue;
      above.views.delete(changed);
      if (above.views.size === 0) dropped = aboves.delete(node) || dropped;
    }
    const observer = aboveObserver;
    if (!dropped || !observer) return;
    // An observer cannot stop watching one element: it starts again with
    // those that still have a view in them. What it has seen and not yet
    // told of would be lost with that, so it is taken in first: another
    // view's holder may have been turned in the same breath.
    const pending = observer.takeRecords?.() ?? [];
    observer.disconnect();
    if (aboves.size === 0) aboveObserver = null;
    else
      for (const node of aboves.keys()) observer.observe(node, ABOVE_OPTIONS);
    heardAbove(pending);
  };
}

/** The glass views that are measured again when something they are in moves. */
const movers = new Set<{ element: DomElement; update: () => void }>();

/**
 * A transition or an animation started or stopped somewhere. One listener
 * serves every glass view: what is remembered of the things under the element
 * it came from is read again once, however many views are under it, and then
 * each of those views is measured. These events reach the window from
 * wherever they happen.
 */
function heardMotion(event?: { target?: unknown }): void {
  const target = event?.target as DomElement | null | undefined;
  if (!target || typeof target.contains !== 'function') return;
  const under: Array<() => void> = [];
  for (const mover of movers) {
    if (target.contains(mover.element)) under.push(mover.update);
  }
  if (under.length === 0) return;
  // What is remembered of the things the views are in is as old as their
  // last written style: the motion may have turned one of them since.
  rereadAbove(target);
  for (const update of under) update();
}

/** Calls `update` when a transition or an animation of `element`, or of anything it is in, starts or stops. */
function watchMotion(element: DomElement, update: () => void): () => void {
  const mover = { element, update };
  if (movers.size === 0) {
    for (const type of MOTION_EVENTS) dom.addEventListener?.(type, heardMotion);
  }
  movers.add(mover);
  return () => {
    movers.delete(mover);
    if (movers.size > 0) return;
    for (const type of MOTION_EVENTS) {
      dom.removeEventListener?.(type, heardMotion);
    }
  };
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
    const [across, down] = cornerRadius(
      computed[name],
      outerWidth,
      outerHeight
    );
    // Inside the border the corner is smaller by the border on each side:
    // across by the left or right one, down by the top or bottom one. Two
    // borders that differ turn a round corner into an arc of an ellipse.
    const innerDown = down - edge(borderA);
    const innerAcross = across - edge(borderB);
    if (innerDown <= 0 || innerAcross <= 0) return 0;
    if (Math.abs(innerAcross - innerDown) > 0.5) elliptical = true;
    return Math.min(innerAcross, innerDown);
  };
  const radii: LensRadii = [
    inner('borderTopLeftRadius', 'borderTopWidth', 'borderLeftWidth'),
    inner('borderTopRightRadius', 'borderTopWidth', 'borderRightWidth'),
    inner('borderBottomRightRadius', 'borderBottomWidth', 'borderRightWidth'),
    inner('borderBottomLeftRadius', 'borderBottomWidth', 'borderLeftWidth'),
  ];
  return {
    width,
    height,
    radii,
    elliptical,
    turned: turnedOnPage(element),
  };
}

const sameShape = (a: GlassShape | null, b: GlassShape | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.width === b.width &&
    a.height === b.height &&
    a.elliptical === b.elliptical &&
    a.turned === b.turned &&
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
    // A transition or an animation of the view, or of anything it is in, can
    // turn it and set it upright again without a change of size. It is
    // measured when one starts and when one ends.
    const unmoved = watchMotion(element, update);
    // A style or a class written on anything the view is in can turn it or
    // set it upright at once, with no transition and no change of size.
    const unwatch = watchAbove(element, update);
    return () => {
      observer.disconnect();
      unwatch();
      unmoved();
    };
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
      // The rect is the view as the page shows it: larger or smaller where
      // the view, or what holds it, is scaled. The light is placed in the
      // view's own px, from the corner inside its border.
      const rect = element.getBoundingClientRect();
      const scale = (onPage: number, laidOut: number): number =>
        laidOut > 0 && onPage > 0 ? onPage / laidOut : 1;
      const x =
        (event.clientX - rect.left) / scale(rect.width, element.offsetWidth) -
        element.clientLeft;
      const y =
        (event.clientY - rect.top) / scale(rect.height, element.offsetHeight) -
        element.clientTop;
      element.style.setProperty('--rnblur-press-x', `${x.toFixed(1)}px`);
      element.style.setProperty('--rnblur-press-y', `${y.toFixed(1)}px`);
    };
    // The box of a turned view on the page cannot be mapped back to the
    // view by a scale each way. Its light is in the middle, where the
    // gradient is without the two properties.
    let turned = false;
    const onDown = (event: DomPointerEvent) => {
      down = true;
      turned = turnedOnPage(element);
      if (turned) {
        element.style.removeProperty('--rnblur-press-x');
        element.style.removeProperty('--rnblur-press-y');
      } else place(event);
      setPressed(true);
    };
    const onMove = (event: DomPointerEvent) => {
      if (down && !turned) place(event);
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
