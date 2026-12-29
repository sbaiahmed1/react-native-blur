import { useSyncExternalStore } from 'react';
import { dom } from './glassDom.web';

/**
 * How this browser draws Liquid Glass.
 *
 * - `backdrop`: an SVG lens runs as a `backdrop-filter`, so the glass refracts
 *   whatever is behind it. Chromium only: Safari and Firefox accept the same
 *   CSS and draw nothing for it.
 * - `none`: no refraction. LiquidGlassView draws its blur fallback.
 */
export type GlassRoute = 'backdrop' | 'none';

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
  route =
    drawsMaps &&
    typeof dom.ResizeObserver === 'function' &&
    isChromium() &&
    css.supports('backdrop-filter', 'url(#a)')
      ? 'backdrop'
      : 'none';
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
