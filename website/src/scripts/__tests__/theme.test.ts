import { describe, expect, test } from 'vitest';

import { nextChoice, resolveTheme } from '../theme';

describe('resolveTheme', () => {
  test('a stored light or dark choice wins over the system', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  test('no choice or system follows the system', () => {
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  test('an unknown stored value follows the system', () => {
    expect(resolveTheme('sepia', true)).toBe('dark');
  });
});

test('the switch cycles system, light, dark', () => {
  expect(nextChoice('system')).toBe('light');
  expect(nextChoice('light')).toBe('dark');
  expect(nextChoice('dark')).toBe('system');
});
