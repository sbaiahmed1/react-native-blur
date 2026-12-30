import { useSyncExternalStore } from 'react';
import { dom } from './glassDom.web';
import type { DomCanvas, DomElement, DomResizeObserver } from './glassDom.web';
import { page } from './glassMirrorDom.web';

/**
 * How this browser draws Liquid Glass.
 *
 * - `backdrop`: an SVG lens runs as a `backdrop-filter`, so the glass refracts
 *   whatever is behind it. Chromium only: Safari and Firefox accept the same
 *   CSS and draw nothing for it.
 * - `mirror`: the glass keeps a live copy of what is behind it and runs the
 *   lens as a `filter` on the copy. Safari and Firefox.
 * - `none`: no refraction. LiquidGlassView draws its blur fallback.
 */
export type GlassRoute = 'backdrop' | 'mirror' | 'none';

let route: GlassRoute | undefined;

function isChromium(): boolean {
  const navigator = dom.navigator;
  if (!navigator) return false;
  const brands = navigator.userAgentData?.brands;
  if (brands) return brands.some(({ brand }) => brand === 'Chromium');
  // Chromium without User-Agent Client Hints (old versions, some WebViews).
  // Browsers on iOS are WebKit and say CriOS or EdgiOS, never Chrome/.
  const userAgent = navigator.userAgent ?? '';
  return /\bChrome\/\d+/.test(userAgent) && !/\bEdge\/\d+/.test(userAgent);
}

/** Whether the page can keep a copy of the backdrop that nothing but the eye meets. */
function canMirror(supports: (property: string, value: string) => boolean) {
  const element = page.HTMLElement?.prototype;
  return (
    typeof page.MutationObserver === 'function' &&
    typeof page.requestAnimationFrame === 'function' &&
    typeof page.getComputedStyle === 'function' &&
    // `inert` keeps the copy out of focus order, hit testing and the
    // accessibility tree.
    !!element &&
    'inert' in element &&
    supports('filter', 'url(#a)')
  );
}

/**
 * Whether the page lays its elements out: a box of 8 px measures 8 px. A DOM
 * written for tests, such as happy-dom, has every API the mirror asks for
 * and gives every element a rect of zeros. The mirror places its copies by
 * measurement and would only run a user's unit tests through work that
 * shows nothing. Null when there is nowhere to put the box yet.
 */
function laysOut(): boolean | null {
  const document = page.document;
  const parent = document?.body ?? document?.documentElement;
  if (!document || !parent || typeof parent.appendChild !== 'function') {
    return null;
  }
  const probe = document.createElement('div');
  probe.setAttribute(
    'style',
    'position:absolute;left:0;top:0;width:8px;height:8px;visibility:hidden;pointer-events:none'
  );
  parent.appendChild(probe);
  const width =
    typeof probe.getBoundingClientRect === 'function'
      ? probe.getBoundingClientRect().width
      : 0;
  parent.removeChild(probe);
  return width > 0;
}

/**
 * Whether a canvas gives a 2D context to draw the lens maps on. Some
 * browsers have the canvas and refuse the context, to resist fingerprinting
 * or for want of memory: there the glass could not be bent, and says so.
 */
function hasContext(canvas: DomCanvas): boolean {
  try {
    return !!canvas.getContext('2d');
  } catch {
    return false;
  }
}

/** Who hears when the route changes. */
const listeners = new Set<() => void>();
let awaitsBody = false;

/**
 * A page asked before it has a body is asked again when the document has
 * been read, and the glass views on it are told. They would otherwise keep
 * the blur until something else made them render.
 */
function watchForBody(): void {
  if (awaitsBody || typeof dom.addEventListener !== 'function') return;
  awaitsBody = true;
  const ready = (): void => {
    dom.removeEventListener?.('DOMContentLoaded', ready);
    awaitsBody = false;
    if (route === undefined && glassRoute() !== 'none') {
      for (const listener of [...listeners]) listener();
    }
  };
  // Called on the window, not as a function on its own.
  dom.addEventListener('DOMContentLoaded', ready);
}
let shown: DomResizeObserver | null = null;

/**
 * A page that lays nothing out may only be hidden for now: a frame that is
 * not displayed, or a body held back until the page has loaded. Its answer
 * is `none` until something on it gets a size. Then the page is asked again,
 * and the glass views on it are told.
 */
function watchForLayout(): void {
  const Resize = dom.ResizeObserver;
  const document = page.document;
  if (shown || !Resize || !document) return;
  const observer = new Resize(() => {
    if (shown !== observer || laysOut() !== true) return;
    observer.disconnect();
    shown = null;
    // Only a page that passed every other check gets this far.
    route = 'mirror';
    for (const listener of [...listeners]) listener();
  });
  // A DOM written for tests may have an observer in name only.
  if (typeof observer.observe !== 'function') return;
  shown = observer;
  for (const target of [document.documentElement, document.body]) {
    if (target) observer.observe(target as unknown as DomElement);
  }
}

/**
 * Detects the route once the browser globals exist. During server-side
 * rendering it reports `none` and does not remember it.
 */
export function glassRoute(): GlassRoute {
  if (route !== undefined) return route;
  const document = dom.document;
  const css = dom.CSS;
  if (!document || typeof css?.supports !== 'function') return 'none';
  const canvas =
    typeof document.createElement === 'function'
      ? document.createElement('canvas')
      : null;
  const drawsMaps =
    !!canvas &&
    typeof canvas.getContext === 'function' &&
    typeof canvas.toDataURL === 'function' &&
    hasContext(canvas);
  const supports = (property: string, value: string): boolean =>
    css.supports!(property, value);
  if (!drawsMaps || typeof dom.ResizeObserver !== 'function') route = 'none';
  else if (isChromium() && supports('backdrop-filter', 'url(#a)')) {
    route = 'backdrop';
  } else if (!canMirror(supports)) route = 'none';
  else {
    const drawn = laysOut();
    // Before there is a body to measure in, say no and ask again later.
    if (drawn === null) {
      watchForBody();
      return 'none';
    }
    route = drawn ? 'mirror' : 'none';
    if (!drawn) watchForLayout();
  }
  return route;
}

// The route changes once at most while a page is open: from `none` to
// `mirror`, on a page that laid nothing out when it was first asked.
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const serverRoute = (): GlassRoute => 'none';

/** The route, `none` on the server and for the first client render so hydration matches. */
export function useGlassRoute(): GlassRoute {
  return useSyncExternalStore(subscribe, glassRoute, serverRoute);
}

/** Test hook: forget the detected route. */
export function resetGlassRouteForTests(): void {
  route = undefined;
  shown?.disconnect?.();
  shown = null;
  awaitsBody = false;
}
