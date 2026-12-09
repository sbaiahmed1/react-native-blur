export type ThemeChoice = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

/** Whether the light theme is offered. Until every component draws in theme colors, light mode
 * would paint white text on white, so the site stays dark and hides the theme switch. Set to
 * true once no component hardcodes white (#246). */
export const LIGHT_THEME_READY = false;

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

/** The theme switch's choice, kept in memory so the switch keeps cycling when storage is blocked. `save` stores each new choice and may throw. */
export function themeSwitch(initial: ThemeChoice, save: (choice: ThemeChoice) => void) {
  let current = initial;
  return {
    choice: () => current,
    press(): ThemeChoice {
      current = nextChoice(current);
      try {
        save(current);
      } catch {
        // The choice still applies to this page when storage is blocked.
      }
      return current;
    },
  };
}
