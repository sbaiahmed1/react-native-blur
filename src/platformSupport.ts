import { Platform } from 'react-native';

import NativeReactNativeBlur from './NativeReactNativeBlur';
import { warnOnce } from './warnOnce';

let iosLiquidGlass: boolean | undefined;

function majorVersion(): number {
  return Number.parseInt(String(Platform.Version), 10);
}

function readIosLiquidGlass(): boolean {
  const constants = NativeReactNativeBlur?.getConstants();
  if (constants) return constants.isLiquidGlassAvailable;
  warnOnce(
    'native-module',
    '[react-native-blur] The native module is missing, so Liquid Glass support is read from the iOS version. Rebuild the app.'
  );
  return majorVersion() >= 26;
}

/**
 * Whether LiquidGlassView renders native glass on this device. On iOS it is
 * what the app really renders: iOS 26 or later, built with Xcode 26 or later,
 * and not opted out of the new design. On Android it needs Android 13 (API 33).
 *
 * On the web (`platformSupport.web.ts`) it is whether the browser draws the
 * glass and not the blur fallback. It is false during server-side rendering,
 * so a component that renders on a server reads `useLiquidGlassAvailable`.
 */
export function isLiquidGlassAvailable(): boolean {
  if (Platform.OS === 'android') return majorVersion() >= 33;
  if (Platform.OS !== 'ios') return false;
  if (iosLiquidGlass === undefined) iosLiquidGlass = readIosLiquidGlass();
  return iosLiquidGlass;
}

/**
 * `isLiquidGlassAvailable()` as a hook. On iOS and Android the answer never
 * changes while the app runs. On the web it is false while a page rendered on
 * a server hydrates, so read it through this hook in a component.
 */
export function useLiquidGlassAvailable(): boolean {
  return isLiquidGlassAvailable();
}
