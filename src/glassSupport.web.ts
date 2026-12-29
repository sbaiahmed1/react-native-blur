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
  } else route = canMirror(supports) ? 'mirror' : 'none';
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
