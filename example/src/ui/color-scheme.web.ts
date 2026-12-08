import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';

import { useForcedColorScheme } from './color-scheme-override';

type Scheme = ReturnType<typeof Appearance.getColorScheme>;

function subscribe(onChange: () => void) {
  const subscription = Appearance.addChangeListener(onChange);
  return () => subscription.remove();
}

const getScheme = (): Scheme => Appearance.getColorScheme();

// The static export renders on the server in light, so hydration starts light and switches after.
const getServerScheme = (): Scheme => 'light';

/** The color scheme: a forced one when set, else the browser's, hydration safe for the static web export. */
export function useColorScheme(): Scheme {
  const forced = useForcedColorScheme();
  const browser = useSyncExternalStore(subscribe, getScheme, getServerScheme);
  return forced ?? browser;
}
