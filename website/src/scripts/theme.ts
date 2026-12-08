export type ThemeChoice = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

/** The localStorage key holding the visitor's theme choice. */
export const THEME_KEY = 'rnb-theme';

/** The theme to paint: a stored light or dark choice, else the system's. The inline head script in BaseLayout mirrors this. */
export function resolveTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') return stored;
  return prefersDark ? 'dark' : 'light';
}

/** The choice after a press on the theme switch. */
export function nextChoice(choice: ThemeChoice): ThemeChoice {
  if (choice === 'system') return 'light';
  if (choice === 'light') return 'dark';
  return 'system';
}
