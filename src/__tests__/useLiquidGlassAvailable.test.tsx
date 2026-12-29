import TestRenderer, { act } from 'react-test-renderer';

import * as nativeIndex from '../index';
import * as webIndex from '../index.web';
import { resetGlassRouteForTests } from '../glassSupport.web';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** What the hook returns in a mounted component. */
function read(useAvailable: () => boolean): boolean {
  let value: boolean | undefined;
  const Probe = () => {
    value = useAvailable();
    return null;
  };
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<Probe />);
  });
  act(() => renderer.unmount());
  return value as boolean;
}

const BROWSER_GLOBALS = [
  'document',
  'navigator',
  'CSS',
  'ResizeObserver',
] as const;
const globals = globalThis as Record<string, unknown>;

describe('useLiquidGlassAvailable', () => {
  let before: Array<PropertyDescriptor | undefined> = [];

  beforeEach(() => {
    before = BROWSER_GLOBALS.map((name) =>
      Object.getOwnPropertyDescriptor(globals, name)
    );
    resetGlassRouteForTests();
  });

  afterEach(() => {
    BROWSER_GLOBALS.forEach((name, index) => {
      const descriptor = before[index];
      if (descriptor) Object.defineProperty(globals, name, descriptor);
      else delete globals[name];
    });
    resetGlassRouteForTests();
  });

  it('is exported by both entries', () => {
    expect(typeof nativeIndex.useLiquidGlassAvailable).toBe('function');
    expect(typeof webIndex.useLiquidGlassAvailable).toBe('function');
  });

  it('gives the answer of isLiquidGlassAvailable on native', () => {
    expect(read(nativeIndex.useLiquidGlassAvailable)).toBe(
      nativeIndex.isLiquidGlassAvailable()
    );
  });

  it('is true on native where the device draws the glass', () => {
    jest.isolateModules(() => {
      jest.doMock('../NativeReactNativeBlur', () => ({
        __esModule: true,
        default: { getConstants: () => ({ isLiquidGlassAvailable: true }) },
      }));
      const support =
        require('../platformSupport') as typeof import('../platformSupport');
      expect(support.isLiquidGlassAvailable()).toBe(true);
      expect(read(support.useLiquidGlassAvailable)).toBe(true);
    });
    jest.dontMock('../NativeReactNativeBlur');
  });

  it('is false on the web where there is no browser', () => {
    expect(read(webIndex.useLiquidGlassAvailable)).toBe(false);
    expect(webIndex.isLiquidGlassAvailable()).toBe(false);
  });

  it('is true on the web in a browser that draws the lens', () => {
    const page: Record<string, unknown> = {
      document: {
        createElement: () => ({ getContext: () => ({}), toDataURL: () => '' }),
      },
      navigator: {
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
      },
      CSS: { supports: () => true },
      ResizeObserver: function ResizeObserver() {},
    };
    for (const name of BROWSER_GLOBALS) {
      Object.defineProperty(globals, name, {
        value: page[name],
        configurable: true,
        writable: true,
      });
    }
    resetGlassRouteForTests();
    expect(webIndex.isLiquidGlassAvailable()).toBe(true);
    expect(read(webIndex.useLiquidGlassAvailable)).toBe(true);
  });
});
