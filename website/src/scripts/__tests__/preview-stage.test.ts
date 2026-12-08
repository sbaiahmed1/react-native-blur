import { describe, expect, test } from 'vitest';

import { chooseTab, filmMessage, isFilmReady, pauseLabel, stepTab } from '../preview-stage';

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

describe('the web version', () => {
  const web = { view: 'web' as const, webLoaded: true };

  test('runs only while the stage plays, shows Web and is on screen', () => {
    expect(filmMessage(web, true, true)).toEqual({ type: 'rnb-film', playing: true });
    expect(filmMessage(web, false, true).playing).toBe(false);
    expect(filmMessage(web, true, false).playing).toBe(false);
    expect(filmMessage({ view: 'ios', webLoaded: true }, true, true).playing).toBe(false);
  });

  test('the pause button names what it pauses', () => {
    expect(pauseLabel('web', true)).toBe('Pause the web version');
    expect(pauseLabel('web', false)).toBe('Play the web version');
    expect(pauseLabel('android', true)).toBe('Pause the videos');
  });

  test('reads the ready message from the film and nothing else', () => {
    expect(isFilmReady({ type: 'rnb-film-ready' })).toBe(true);
    expect(isFilmReady({ type: 'rnb-film', playing: true })).toBe(false);
    expect(isFilmReady('ready')).toBe(false);
    expect(isFilmReady(null)).toBe(false);
  });
});
