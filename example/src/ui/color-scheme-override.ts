import { createContext, useContext } from 'react';

type Scheme = 'light' | 'dark';

const Forced = createContext<Scheme | null>(null);

/** Forces a color scheme on everything below it, whatever the system uses. */
export const ColorSchemeOverride = Forced.Provider;

/** The forced color scheme, or null when nothing above forces one. */
export function useForcedColorScheme(): Scheme | null {
  return useContext(Forced);
}
