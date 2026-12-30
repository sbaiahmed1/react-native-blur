import { glassRoute, resetGlassRouteForTests } from '../glassSupport.web';
import { isLiquidGlassAvailable } from '../platformSupport.web';

const SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1';
const FIREFOX =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0';
const CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

const NAMES = [
  'document',
  'navigator',
  'CSS',
  'ResizeObserver',
  'MutationObserver',
  'requestAnimationFrame',
  'getComputedStyle',
  'HTMLElement',
];
const globals = globalThis as Record<string, unknown>;
let before: PropertyDescriptor[] = [];

/** A browser with everything the glass asks for, less what `without` names. */
function browser(userAgent: string, without: string[] = []) {
  const all: Record<string, unknown> = {
    document: {
      createElement: () => ({
        getContext: () => ({}),
        toDataURL: () => '',
        setAttribute() {},
        // A DOM that lays nothing out measures every box as zero.
        getBoundingClientRect: () => ({
          left: 0,
          top: 0,
          width: without.includes('layout') ? 0 : 8,
          height: without.includes('layout') ? 0 : 8,
        }),
      }),
      body: without.includes('body')
        ? null
        : { appendChild() {}, removeChild() {} },
      documentElement: null,
    },
    navigator: { userAgent },
    CSS: { supports: () => true },
    ResizeObserver: function ResizeObserver() {},
    MutationObserver: function MutationObserver() {},
    requestAnimationFrame: () => 0,
    getComputedStyle: () => ({}),
    HTMLElement: {
      prototype: without.includes('inert') ? {} : { inert: false },
    },
  };
  for (const name of NAMES) {
    Object.defineProperty(globals, name, {
      value: without.includes(name) ? undefined : all[name],
      configurable: true,
      writable: true,
    });
  }
  resetGlassRouteForTests();
}

beforeEach(() => {
  before = NAMES.map(
    (name) =>
      Object.getOwnPropertyDescriptor(globals, name) ?? {
        value: undefined,
        configurable: true,
        writable: true,
      }
  );
});

afterEach(() => {
  NAMES.forEach((name, index) =>
    Object.defineProperty(globals, name, before[index]!)
  );
  resetGlassRouteForTests();
});

describe('glassRoute', () => {
  it('is none where there is no page', () => {
    browser(SAFARI, ['document']);
    expect(glassRoute()).toBe('none');
    expect(isLiquidGlassAvailable()).toBe(false);
  });

  it('filters the backdrop in Chromium', () => {
    browser(CHROME);
    expect(glassRoute()).toBe('backdrop');
  });

  it('mirrors the backdrop in Safari and Firefox', () => {
    browser(SAFARI);
    expect(glassRoute()).toBe('mirror');
    expect(isLiquidGlassAvailable()).toBe(true);
    browser(FIREFOX);
    expect(glassRoute()).toBe('mirror');
  });

  it('falls back to the blur where a copy could not be kept out of reach', () => {
    browser(SAFARI, ['inert']);
    expect(glassRoute()).toBe('none');
    browser(SAFARI, ['MutationObserver']);
    expect(glassRoute()).toBe('none');
    browser(FIREFOX, ['requestAnimationFrame']);
    expect(glassRoute()).toBe('none');
  });

  it('declines a DOM that lays nothing out, such as happy-dom', () => {
    browser(SAFARI, ['layout']);
    expect(glassRoute()).toBe('none');
    expect(isLiquidGlassAvailable()).toBe(false);
    // Chromium's route is not decided by this.
    browser(CHROME, ['layout']);
    expect(glassRoute()).toBe('backdrop');
  });

  it('asks again when a page that laid nothing out is shown', () => {
    // A frame that is not displayed, or a body held back while the page loads.
    browser(SAFARI, ['layout']);
    const page = globals.document as {
      body: object;
      createElement: () => { getBoundingClientRect: () => object };
    };
    let fire = (): void => {};
    const watched: unknown[] = [];
    let stopped = 0;
    Object.defineProperty(globals, 'ResizeObserver', {
      value: function ResizeObserver(callback: () => void) {
        fire = callback;
        return {
          observe: (target: unknown) => watched.push(target),
          disconnect: () => {
            stopped += 1;
          },
        };
      },
      configurable: true,
      writable: true,
    });
    expect(glassRoute()).toBe('none');
    expect(watched).toEqual([page.body]);
    // Something got a size, and the page still lays nothing out.
    fire();
    expect(glassRoute()).toBe('none');
    expect(stopped).toBe(0);
    // Now it is shown.
    const hidden = page.createElement;
    page.createElement = () => ({
      ...hidden(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 8, height: 8 }),
    });
    fire();
    expect(glassRoute()).toBe('mirror');
    expect(isLiquidGlassAvailable()).toBe(true);
    expect(stopped).toBe(1);
  });

  it('is none where a canvas gives no context to draw the lens maps on', () => {
    browser(CHROME);
    const page = globals.document as { createElement: () => object };
    const create = page.createElement;
    page.createElement = () => ({ ...create(), getContext: () => null });
    expect(glassRoute()).toBe('none');
    expect(isLiquidGlassAvailable()).toBe(false);
    // One that throws at the request counts the same.
    resetGlassRouteForTests();
    page.createElement = () => ({
      ...create(),
      getContext: () => {
        throw new Error('SecurityError');
      },
    });
    expect(glassRoute()).toBe('none');
  });

  it('asks by itself once the document has a body', () => {
    browser(SAFARI, ['body']);
    const heard: Record<string, Array<() => void>> = {};
    const page = globals as {
      addEventListener?: unknown;
      removeEventListener?: unknown;
    };
    page.addEventListener = function (
      this: unknown,
      type: string,
      listener: () => void
    ) {
      // A browser refuses a listener that is not added on the window.
      if (this !== globalThis) throw new TypeError('Illegal invocation');
      (heard[type] ??= []).push(listener);
    };
    page.removeEventListener = (type: string, listener: () => void) => {
      heard[type] = (heard[type] ?? []).filter((other) => other !== listener);
    };
    try {
      expect(glassRoute()).toBe('none');
      expect(glassRoute()).toBe('none');
      // One listener, however often the page is asked.
      expect(heard.DOMContentLoaded).toHaveLength(1);
      Object.defineProperty(globals, 'document', {
        value: {
          ...(globals.document as object),
          body: { appendChild() {}, removeChild() {} },
        },
        configurable: true,
        writable: true,
      });
      heard.DOMContentLoaded![0]!();
      expect(heard.DOMContentLoaded).toHaveLength(0);
      expect(isLiquidGlassAvailable()).toBe(true);
    } finally {
      delete page.addEventListener;
      delete page.removeEventListener;
    }
  });

  it('asks again once there is a body to measure in', () => {
    browser(SAFARI, ['body']);
    expect(glassRoute()).toBe('none');
    Object.defineProperty(globals, 'document', {
      value: {
        ...(globals.document as object),
        body: { appendChild() {}, removeChild() {} },
      },
      configurable: true,
      writable: true,
    });
    expect(glassRoute()).toBe('mirror');
  });

  it('remembers the route once it is detected', () => {
    browser(SAFARI);
    expect(glassRoute()).toBe('mirror');
    Object.defineProperty(globals, 'navigator', {
      value: { userAgent: CHROME },
      configurable: true,
      writable: true,
    });
    expect(glassRoute()).toBe('mirror');
  });
});
