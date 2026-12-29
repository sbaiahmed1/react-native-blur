import { glassRoute } from './glassSupport.web';

/**
 * Whether LiquidGlassView draws refracting glass in this browser, not its
 * blur fallback. False during server-side rendering, where the browser is not
 * known yet, so read it in an effect when the markup must match on hydration.
 */
export function isLiquidGlassAvailable(): boolean {
  return glassRoute() !== 'none';
}
