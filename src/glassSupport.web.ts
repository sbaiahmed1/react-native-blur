import { useSyncExternalStore } from 'react';
import { dom } from './glassDom.web';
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
    typeof canvas.toDataURL === 'function';
  const supports = (property: string, value: string): boolean =>
    css.supports!(property, value);
  if (!drawsMaps || typeof dom.ResizeObserver !== 'function') route = 'none';
  else if (isChromium() && supports('backdrop-filter', 'url(#a)')) {
    route = 'backdrop';
  } else if (!canMirror(supports)) route = 'none';
  else {
    const drawn = laysOut();
    // Before there is a body to measure in, say no and ask again later.
    if (drawn === null) return 'none';
    route = drawn ? 'mirror' : 'none';
  }
  return route;
}

// The route does not change while a page is open.
const subscribe = () => () => {};
const serverRoute = (): GlassRoute => 'none';

/** The route, `none` on the server and for the first client render so hydration matches. */
export function useGlassRoute(): GlassRoute {
  return useSyncExternalStore(subscribe, glassRoute, serverRoute);
}

/** Test hook: forget the detected route. */
export function resetGlassRouteForTests(): void {
  route = undefined;
}
