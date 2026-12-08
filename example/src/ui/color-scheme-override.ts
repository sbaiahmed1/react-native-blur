import { createContext, useContext, useEffect } from 'react';
import { Appearance, Platform } from 'react-native';

type Scheme = 'light' | 'dark';

const Forced = createContext<Scheme | null>(null);

/** Forces a color scheme on everything below it, whatever the system uses. */
export const ColorSchemeOverride = Forced.Provider;

/** The forced color scheme, or null when nothing above forces one. */
export function useForcedColorScheme(): Scheme | null {
  return useContext(Forced);
}

/** Forces `scheme` on the app's native views while mounted, so native glass and the library's materials follow it too, then follows the system again. The web has no app-wide override. */
export function useNativeColorScheme(scheme: Scheme) {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    Appearance.setColorScheme(scheme);
    return () => Appearance.setColorScheme('auto');
  }, [scheme]);
}
