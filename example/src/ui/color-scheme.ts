import { useColorScheme as useSystemColorScheme } from 'react-native';

import { useForcedColorScheme } from './color-scheme-override';

/** The color scheme: a forced one when set, else the system's. The web twin keeps static rendering and hydration in step. */
export function useColorScheme() {
  const forced = useForcedColorScheme();
  const system = useSystemColorScheme();
  return forced ?? system;
}
