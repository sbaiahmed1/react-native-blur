jest.mock(
  '@sbaiahmed1/react-native-blur',
  () => ({
    isLiquidGlassAvailable: jest.fn(() => true),
    useLiquidGlassAvailable: jest.fn(() => true),
  }),
  {
    virtual: true,
  }
);

import { createElement } from 'react';
import { act, create } from 'react-test-renderer';

import {
  chipFill,
  GLASS_FALLBACK_NOTICE,
  glassFallbackNotice,
  glassNotice,
  mergesGlass,
  mergingBadge,
  mergingNote,
  REDUCE_TRANSPARENCY_NOTICE,
  useGlass,
  useGlassAnswer,
} from '../glass-support';

type Library = {
  isLiquidGlassAvailable: jest.Mock<boolean, []>;
  useLiquidGlassAvailable: jest.Mock<boolean, []>;
};

const library = (): Library => require('@sbaiahmed1/react-native-blur');

describe('glassNotice', () => {
  it('says nothing when glass draws', () => {
    expect(glassNotice(true, false)).toBeUndefined();
  });

  it('names the blur fallback where glass is missing', () => {
    expect(glassNotice(false, false)).toBe(GLASS_FALLBACK_NOTICE);
  });

  it('says nothing while no browser has answered yet', () => {
    expect(glassNotice(undefined, false)).toBeUndefined();
  });

  it('names Reduce Transparency first, since it paints the fallback color on every version', () => {
    expect(glassNotice(true, true)).toBe(REDUCE_TRANSPARENCY_NOTICE);
    expect(glassNotice(false, true)).toBe(REDUCE_TRANSPARENCY_NOTICE);
    expect(glassNotice(undefined, true)).toBe(REDUCE_TRANSPARENCY_NOTICE);
  });
});

describe('glassFallbackNotice', () => {
  it('names what native glass needs on each native platform', () => {
    expect(glassFallbackNotice('ios')).toContain('iOS 26');
    expect(glassFallbackNotice('android')).toContain('Android 13');
  });

  it('blames the browser on the web, where glass draws in most of them', () => {
    expect(glassFallbackNotice('web')).toContain('This browser cannot draw');
  });

  it('every platform says that the preview shows the blur fallback', () => {
    for (const os of ['ios', 'android', 'web']) {
      expect(glassFallbackNotice(os)).toContain('shows the blur fallback');
    }
  });
});

describe('chipFill', () => {
  it('leaves an unselected chip as plain glass', () => {
    for (const glass of [true, false]) {
      for (const reduce of [true, false]) {
        expect(chipFill(false, glass, reduce)).toBe('none');
      }
    }
  });

  it('lets glass carry the accent tint', () => {
    expect(chipFill(true, true, false)).toBe('tint');
  });

  it('fills a selected chip solid where the tint is diluted or dropped', () => {
    expect(chipFill(true, false, false)).toBe('solid');
    expect(chipFill(true, false, true)).toBe('solid');
    expect(chipFill(true, true, true)).toBe('solid');
  });
});

describe('merging', () => {
  it('merges wherever glass draws on iOS and on the web', () => {
    expect(mergesGlass(true, 'ios')).toBe(true);
    expect(mergesGlass(true, 'web')).toBe(true);
    expect(mergesGlass(false, 'ios')).toBe(false);
    expect(mergesGlass(false, 'web')).toBe(false);
  });

  it('never merges on Android, with native glass or without', () => {
    expect(mergesGlass(true, 'android')).toBe(false);
    expect(mergesGlass(false, 'android')).toBe(false);
  });

  it('badges the container as iOS 26 in an app and adds the web in a browser', () => {
    expect(mergingBadge('ios')).toBe('iOS 26');
    expect(mergingBadge('android')).toBe('iOS 26');
    expect(mergingBadge('web')).toBe('iOS 26 and web');
  });

  it('keeps the native footnotes as they were', () => {
    expect(mergingNote(true, 24, 'ios')).toBe(
      'Glass views closer than 24 points blend into one shape.'
    );
    const apart = 'Merging needs iOS 26. Here each button draws its own glass.';
    expect(mergingNote(false, 24, 'ios')).toBe(apart);
    expect(mergingNote(true, 24, 'android')).toBe(apart);
    expect(mergingNote(false, 24, 'android')).toBe(apart);
  });

  it('gives the distance the web merges at: 0.7 of the spacing', () => {
    expect(mergingNote(true, 24, 'web')).toContain('closer than about 17 ');
    expect(mergingNote(true, 40, 'web')).toContain('closer than about 28 ');
  });

  it('says that nothing merges in a browser that draws the blur fallback', () => {
    expect(mergingNote(false, 24, 'web')).toContain('nothing merges');
  });

  it('describes merging while no browser has answered yet', () => {
    expect(mergingNote(undefined, 24, 'web')).toBe(
      mergingNote(true, 24, 'web')
    );
  });
});

/** What a hook returns in a mounted component. */
function read<T>(useValue: () => T): T {
  const out: { value?: T } = {};
  const Probe = () => {
    out.value = useValue();
    return null;
  };
  act(() => {
    create(createElement(Probe));
  });
  return out.value as T;
}

describe('glass hooks', () => {
  it('ask the library nothing when the file loads, so a server and a browser start alike', () => {
    jest.isolateModules(() => {
      const { isLiquidGlassAvailable, useLiquidGlassAvailable } = library();
      isLiquidGlassAvailable.mockClear();
      useLiquidGlassAvailable.mockClear();
      require('../glass-support');
      expect(isLiquidGlassAvailable).not.toHaveBeenCalled();
      expect(useLiquidGlassAvailable).not.toHaveBeenCalled();
    });
  });

  it('read glass from the hook of the library, never from its function', () => {
    const { isLiquidGlassAvailable, useLiquidGlassAvailable } = library();
    isLiquidGlassAvailable.mockClear();
    useLiquidGlassAvailable.mockReturnValue(true);
    expect(read(useGlass)).toBe(true);
    useLiquidGlassAvailable.mockReturnValue(false);
    expect(read(useGlass)).toBe(false);
    expect(isLiquidGlassAvailable).not.toHaveBeenCalled();
  });

  it('know the answer in a mounted app', () => {
    const { useLiquidGlassAvailable } = library();
    useLiquidGlassAvailable.mockReturnValue(true);
    expect(read(useGlassAnswer)).toBe(true);
    useLiquidGlassAvailable.mockReturnValue(false);
    expect(read(useGlassAnswer)).toBe(false);
  });
});
