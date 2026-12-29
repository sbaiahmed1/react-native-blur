import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useLiquidGlassAvailable } from '@sbaiahmed1/react-native-blur';

/**
 * Same gate as LiquidGlassView: whether it draws glass here and not its blur
 * fallback. A hook and not a constant, because on the web the library answers
 * false on a server and while a server-rendered page hydrates. A constant read
 * when this file loads would differ between the two and break hydration.
 */
export function useGlass(): boolean {
  return useLiquidGlassAvailable();
}

const subscribe = () => () => {};
const known = () => true;
const unknown = () => false;

/**
 * `useGlass()` for a text about the fallback: undefined on a server and while
 * its page hydrates, when no browser has answered yet. The exported web page
 * then never says that a browser cannot draw glass before it has asked one.
 * A native app always knows.
 */
export function useGlassAnswer(): boolean | undefined {
  const glass = useGlass();
  return useSyncExternalStore(subscribe, known, unknown) ? glass : undefined;
}

/** Whether LiquidGlassContainer merges nearby glass: wherever glass draws on iOS and on the web, never on Android. */
export function mergesGlass(glass: boolean, os: string = Platform.OS): boolean {
  return glass && os !== 'android';
}

const FALLBACK_NOTICES: Record<string, string> = {
  ios: 'Native glass needs iOS 26 and an Xcode 26 build. This preview shows the blur fallback.',
  android:
    'Native glass needs Android 13. This preview shows the blur fallback.',
  web: 'This browser cannot draw Liquid Glass. This preview shows the blur fallback.',
};

/** Why a platform shows the blur fallback where glass is missing. */
export function glassFallbackNotice(os: string = Platform.OS): string {
  return FALLBACK_NOTICES[os] ?? (FALLBACK_NOTICES.web as string);
}

export const GLASS_FALLBACK_NOTICE = glassFallbackNotice();

export const REDUCE_TRANSPARENCY_NOTICE =
  'Reduce Transparency is on, so glass shows its fallback color.';

/**
 * Why glass looks flat here. Reduce Transparency wins, since it paints the
 * fallback color on every version. `glass` is undefined while a browser has
 * not answered yet, and there is nothing to say then.
 */
export function glassNotice(
  glass: boolean | undefined,
  reduceTransparency: boolean
): string | undefined {
  if (reduceTransparency) return REDUCE_TRANSPARENCY_NOTICE;
  return glass === false ? GLASS_FALLBACK_NOTICE : undefined;
}

/** How a selected glass chip shows the accent. The blur fallback dilutes the tint and Reduce Transparency drops it. */
export function chipFill(
  selected: boolean,
  glass: boolean,
  reduceTransparency: boolean
): 'none' | 'tint' | 'solid' {
  if (!selected) return 'none';
  return glass && !reduceTransparency ? 'tint' : 'solid';
}

/** Where LiquidGlassContainer merges glass, for the badge next to its name. */
export function mergingBadge(os: string = Platform.OS): string {
  return os === 'web' ? 'iOS 26 and web' : 'iOS 26';
}

/**
 * What the merging demo says under its buttons. `glass` is undefined while a
 * browser has not answered yet: the page then says what the container does
 * where glass draws.
 */
export function mergingNote(
  glass: boolean | undefined,
  spacing: number,
  os: string = Platform.OS
): string {
  if (!mergesGlass(glass ?? true, os)) {
    return os === 'web'
      ? 'This browser cannot draw Liquid Glass, so nothing merges. Each button draws its own blur.'
      : 'Merging needs iOS 26. Here each button draws its own glass.';
  }
  // The web starts to pull two views together at 0.7 of the spacing.
  return os === 'web'
    ? `With a spacing of ${spacing}, glass views start to blend when they are closer than about ${Math.round(0.7 * spacing)} points.`
    : `Glass views closer than ${spacing} points blend into one shape.`;
}
