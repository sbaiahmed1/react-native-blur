import { glassRoute, useGlassRoute } from './glassSupport.web';

/**
 * Whether LiquidGlassView draws refracting glass in this browser, not its
 * blur fallback. False during server-side rendering, where the browser is not
 * known yet, so a component that renders on a server and reads it during
 * render gets markup that does not match. Use `useLiquidGlassAvailable` there.
 */
export function isLiquidGlassAvailable(): boolean {
  return glassRoute() !== 'none';
}

/**
 * `isLiquidGlassAvailable()` for use during render. It is false on the server
 * and for the first client render, so hydration matches, and then takes the
 * browser's real answer.
 */
export function useLiquidGlassAvailable(): boolean {
  return useGlassRoute() !== 'none';
}
