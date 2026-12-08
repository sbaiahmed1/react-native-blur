import { describe, expect, test } from 'vitest';

import { chooseTab, stepTab } from '../preview-stage';

describe('chooseTab', () => {
  test('loads the web version on the first Web choice only', () => {
    const first = chooseTab({ view: 'ios', webLoaded: false }, 'web');
    expect(first).toEqual({ state: { view: 'web', webLoaded: true }, loadWeb: true });
    const back = chooseTab(first.state, 'android');
    expect(back).toEqual({ state: { view: 'android', webLoaded: true }, loadWeb: false });
    expect(chooseTab(back.state, 'web').loadWeb).toBe(false);
  });

  test('the desktop iOS and Android tab keeps the last phone, or shows iOS after Web', () => {
    expect(chooseTab({ view: 'android', webLoaded: false }, 'native').state.view).toBe('android');
    expect(chooseTab({ view: 'web', webLoaded: true }, 'native').state.view).toBe('ios');
  });
});

describe('stepTab', () => {
  const tabs = ['ios', 'android', 'web'];
  test('arrow keys move to the next and previous tab and wrap', () => {
    expect(stepTab(tabs, 'ios', 'ArrowRight')).toBe('android');
    expect(stepTab(tabs, 'web', 'ArrowRight')).toBe('ios');
    expect(stepTab(tabs, 'ios', 'ArrowLeft')).toBe('web');
  });

  test('Home and End go to the ends, other keys do nothing', () => {
    expect(stepTab(tabs, 'android', 'Home')).toBe('ios');
    expect(stepTab(tabs, 'android', 'End')).toBe('web');
    expect(stepTab(tabs, 'android', 'Enter')).toBeNull();
  });
});
