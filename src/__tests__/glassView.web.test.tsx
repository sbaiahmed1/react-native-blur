import { useRef } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { acquireLensFilter } from '../glassFilter.web';
import { GLASS_LOOKS } from '../glassLook';
import { useGlassPress, useGlassShape, useLensFilter } from '../glassView.web';
import type { GlassShape } from '../glassView.web';
import type { LensShape } from '../glassLens';

const mockDataImageAnswers: Array<(allowed: boolean) => void> = [];

jest.mock('../glassFilter.web', () => ({
  acquireLensFilter: jest.fn(),
  askForDataImages: jest.fn((answer: (allowed: boolean) => void) => {
    mockDataImageAnswers.push(answer);
    return () => {};
  }),
}));

const acquire = acquireLensFilter as jest.MockedFunction<
  typeof acquireLensFilter
>;

const page = globalThis as unknown as {
  getComputedStyle?: unknown;
  ResizeObserver?: unknown;
};

describe('useGlassShape', () => {
  let style: Record<string, string>;
  let seen: GlassShape | null;

  function Probe({ element }: { element: unknown }) {
    const ref = useRef(element);
    seen = useGlassShape(ref, true, 'key');
    return null;
  }

  const measure = (width: number, height: number): GlassShape | null => {
    seen = null;
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <Probe element={{ clientWidth: width, clientHeight: height }} />
      );
    });
    const shape = seen;
    // The views of a page share their listeners: none is left for the next test.
    act(() => renderer.unmount());
    return shape;
  };

  beforeEach(() => {
    style = {};
    page.getComputedStyle = () => style;
    page.ResizeObserver = class {
      observe() {}
      disconnect() {}
    };
  });

  afterEach(() => {
    delete page.getComputedStyle;
    delete page.ResizeObserver;
  });

  const corners = (value: string) => {
    for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']) {
      style[`border${corner}Radius`] = value;
    }
  };

  it('reads a radius in px as a circular corner', () => {
    corners('24px');
    expect(measure(200, 100)).toEqual({
      width: 200,
      height: 100,
      radii: [24, 24, 24, 24],
      elliptical: false,
      turned: false,
    });
  });

  it('reads a percentage on a square as a circle', () => {
    corners('50%');
    expect(measure(80, 80)).toEqual({
      width: 80,
      height: 80,
      radii: [40, 40, 40, 40],
      elliptical: false,
      turned: false,
    });
  });

  it('takes a percentage of the border box, as CSS does', () => {
    // A circle with a border: 100 px across with 10 px of border on every
    // side, so 80 px of padding box. `50%` is 50 px, and the glass inside
    // the border is a circle of 40 px.
    corners('50%');
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      style[`border${side}Width`] = '10px';
    }
    expect(measure(80, 80)).toEqual({
      width: 80,
      height: 80,
      radii: [40, 40, 40, 40],
      elliptical: false,
      turned: false,
    });
    // Borders above and below only: the border box is 80 by 100 px, and
    // inside the border the corner is 40 px both ways, still a circle.
    style.borderLeftWidth = '0px';
    style.borderRightWidth = '0px';
    expect(measure(80, 80)).toEqual({
      width: 80,
      height: 80,
      radii: [40, 40, 40, 40],
      elliptical: false,
      turned: false,
    });
  });

  it('finds the ellipse that two borders of different widths make of a round corner', () => {
    corners('24px');
    style.borderTopWidth = '10px';
    style.borderLeftWidth = '0px';
    // Top left: 24 px across and 14 px down inside the border.
    const shape = measure(200, 100)!;
    expect(shape.elliptical).toBe(true);
    expect(shape.radii[0]).toBe(14);
    // Equal borders all round keep every corner round, smaller by the border.
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      style[`border${side}Width`] = '10px';
    }
    const round = measure(200, 100)!;
    expect(round.elliptical).toBe(false);
    expect(round.radii[0]).toBe(14);
    // A border wider than the corner leaves a square one.
    style.borderTopWidth = '30px';
    expect(measure(200, 100)!.radii[0]).toBe(0);
  });

  it('finds the ellipse a percentage gives on a view that is not square', () => {
    // CSS clips 200 by 100 px with `50%` to an ellipse: 100 px across each
    // corner and 50 px down. A stadium lens would not follow it.
    corners('50%');
    const shape = measure(200, 100)!;
    expect(shape.elliptical).toBe(true);
    expect(shape.radii).toEqual([50, 50, 50, 50]);
  });

  it('finds a view that its own transform turns', () => {
    corners('24px');
    style.transform = 'matrix(0.7071, 0.7071, -0.7071, 0.7071, 0, 0)';
    expect(measure(200, 100)!.turned).toBe(true);
    // Moved and scaled, it is still upright.
    style.transform = 'matrix(1.5, 0, 0, 1.5, 12, -4)';
    expect(measure(200, 100)!.turned).toBe(false);
    style.transform = 'none';
    expect(measure(200, 100)!.turned).toBe(false);
    // Depth alone, scaled or moved, leaves a flat box as it is.
    style.transform =
      'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 30, 1)';
    expect(measure(200, 100)!.turned).toBe(false);
    // Perspective does not.
    style.transform =
      'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -0.002, 0, 0, 0, 1)';
    expect(measure(200, 100)!.turned).toBe(true);
  });

  it('counts a half turn and a mirror image as turned', () => {
    corners('24px');
    for (const transform of [
      // rotate(180deg) and scaleX(-1), as a 2D and as a 3D matrix.
      'matrix(-1, 0, 0, -1, 0, 0)',
      'matrix(-1, 0, 0, 1, 0, 0)',
      'matrix(1, 0, 0, -1, 0, 0)',
      'matrix3d(-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)',
      'matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)',
    ]) {
      style.transform = transform;
      expect(measure(200, 100)!.turned).toBe(true);
    }
  });

  it('sees at once a turn that is written on what the views are in, with one look for all of them', () => {
    corners('24px');
    const outer = { nodeType: 1, parentNode: null };
    const holder = { nodeType: 1, parentNode: outer };
    const styles = new Map<object, Record<string, string>>([
      [holder, { transform: 'matrix(0.7071, 0.7071, -0.7071, 0.7071, 0, 0)' }],
      [outer, {}],
    ]);
    let asked: object[] = [];
    page.getComputedStyle = (node: object) => {
      asked.push(node);
      return styles.get(node) ?? style;
    };
    const watched: object[] = [];
    let written = (_records: Array<{ target: object }>): void => {};
    let made = 0;
    let stopped = 0;
    const view = page as { MutationObserver?: unknown };
    view.MutationObserver = class {
      constructor(callback: typeof written) {
        made += 1;
        written = callback;
      }
      observe(target: object, options: object) {
        watched.push(target);
        expect(options).toEqual({
          attributes: true,
          attributeFilter: ['style', 'class'],
        });
      }
      disconnect() {
        stopped += 1;
      }
    };
    try {
      const shapes: Array<GlassShape | null> = [null, null];
      const elements = [0, 1].map(() => ({
        clientWidth: 200,
        clientHeight: 100,
        nodeType: 1,
        parentNode: holder,
      }));
      function One({ at }: { at: number }) {
        const ref = useRef(elements[at]);
        shapes[at] = useGlassShape(ref, true, 'key');
        return null;
      }
      let renderer!: TestRenderer.ReactTestRenderer;
      act(() => {
        renderer = TestRenderer.create(
          <>
            <One at={0} />
            <One at={1} />
          </>
        );
      });
      expect(shapes.map((shape) => shape!.turned)).toEqual([true, true]);
      // One observer for both views, and each thing they are in watched once.
      expect(made).toBe(1);
      expect(watched).toEqual([holder, outer]);

      // A write that turns nothing, as a transform that only moves: one look
      // at what was written to, and no view is measured.
      styles.set(holder, {
        transform: 'matrix(0.7071, 0.7071, -0.7071, 0.7071, 30, 0)',
      });
      const before = [...shapes];
      asked = [];
      act(() => written([{ target: holder }, { target: holder }]));
      expect(asked).toEqual([holder, holder]);
      expect(shapes).toEqual(before);
      expect(shapes[0]).toBe(before[0]);

      // The transform is taken off, with no transition and no change of size.
      styles.set(holder, {});
      act(() => written([{ target: holder }]));
      expect(shapes.map((shape) => shape!.turned)).toEqual([false, false]);

      // A write to something no view is in is passed over.
      asked = [];
      act(() => written([{ target: {} }]));
      expect(asked).toEqual([]);

      act(() => renderer.unmount());
      expect(stopped).toBeGreaterThanOrEqual(1);
      // A view that comes later gets an observer of its own again.
      act(() => {
        renderer = TestRenderer.create(<One at={0} />);
      });
      expect(made).toBe(2);
      act(() => renderer.unmount());
    } finally {
      delete view.MutationObserver;
    }
  });

  describe('under something that turns', () => {
    const TURN = 'matrix(0.7071, 0.7071, -0.7071, 0.7071, 0, 0)';
    interface Node {
      nodeType: number;
      parentNode: Node | null;
      clientWidth?: number;
      clientHeight?: number;
      contains(other: unknown): boolean;
    }
    const node = (parentNode: Node | null, size = false): Node => {
      const made: Node = {
        nodeType: 1,
        parentNode,
        ...(size ? { clientWidth: 200, clientHeight: 100 } : null),
        contains(other: unknown) {
          for (let at = other as Node | null; at; at = at.parentNode) {
            if (at === made) return true;
          }
          return false;
        },
      };
      return made;
    };
    let styles: Map<object, Record<string, string>>;
    let heard: Record<string, Array<(event: object) => void>>;
    let written: (records: object[]) => void;
    /** What the observer has seen and not told of yet. */
    let pending: object[];
    const view = globalThis as {
      addEventListener?: unknown;
      removeEventListener?: unknown;
      MutationObserver?: unknown;
    };

    beforeEach(() => {
      corners('24px');
      styles = new Map();
      heard = {};
      pending = [];
      written = () => {};
      page.getComputedStyle = (at: object) => styles.get(at) ?? style;
      view.addEventListener = (
        type: string,
        listener: (event: object) => void
      ) => (heard[type] ??= []).push(listener);
      view.removeEventListener = (
        type: string,
        listener: (event: object) => void
      ) => {
        heard[type] = (heard[type] ?? []).filter((other) => other !== listener);
      };
      view.MutationObserver = class {
        constructor(callback: (records: object[]) => void) {
          written = callback;
        }
        observe() {}
        disconnect() {}
        takeRecords() {
          return pending.splice(0);
        }
      };
    });

    /** Every view a test mounted: the observer they share ends with the last. */
    let mounted: TestRenderer.ReactTestRenderer[] = [];

    afterEach(() => {
      for (const renderer of mounted) act(() => renderer.unmount());
      mounted = [];
      delete view.addEventListener;
      delete view.removeEventListener;
      delete view.MutationObserver;
    });

    /** Mounts a glass view for each element and gives their shapes as they are now. */
    const mount = (elements: Node[]) => {
      const shapes: Array<GlassShape | null> = elements.map(() => null);
      function One({ at }: { at: number }) {
        const ref = useRef(elements[at]);
        shapes[at] = useGlassShape(ref, true, 'key');
        return null;
      }
      const renderers = elements.map((_, at) => {
        let renderer!: TestRenderer.ReactTestRenderer;
        act(() => {
          renderer = TestRenderer.create(<One at={at} />);
        });
        mounted.push(renderer);
        return renderer;
      });
      return { shapes, renderers };
    };

    it('measures again when a transition or an animation of what it is in starts or ends', () => {
      const holder = node(null);
      const element = node(holder, true);
      const { shapes, renderers } = mount([element]);
      expect(shapes[0]!.turned).toBe(false);

      // A transition turns the holder. Nothing is written and no size changes.
      styles.set(holder, { transform: TURN });
      act(() => heard.transitionend![0]!({ target: holder }));
      expect(shapes[0]!.turned).toBe(true);

      // One somewhere else is none of its business.
      styles.set(holder, {});
      act(() => heard.transitionend![0]!({ target: node(null) }));
      expect(shapes[0]!.turned).toBe(true);
      act(() => heard.animationend![0]!({ target: holder }));
      expect(shapes[0]!.turned).toBe(false);

      // Every kind of start and end is heard, and none once the view is gone.
      for (const type of [
        'transitionrun',
        'transitionend',
        'transitioncancel',
        'animationstart',
        'animationend',
        'animationcancel',
      ]) {
        expect(heard[type]).toHaveLength(1);
      }
      act(() => renderers[0]!.unmount());
      for (const listeners of Object.values(heard)) {
        expect(listeners).toHaveLength(0);
      }
    });

    it('hears a motion once for all the views, and looks once at what they are in', () => {
      const holder = node(null);
      const elements = [
        node(holder, true),
        node(holder, true),
        node(holder, true),
      ];
      const { shapes } = mount(elements);
      // One listener for each kind of event, however many views there are.
      for (const listeners of Object.values(heard)) {
        expect(listeners).toHaveLength(1);
      }
      styles.set(holder, { transform: TURN });
      const asked: object[] = [];
      const answer = page.getComputedStyle as (at: object) => object;
      page.getComputedStyle = (at: object) => {
        asked.push(at);
        return answer(at);
      };
      act(() => heard.transitionend![0]!({ target: holder }));
      expect(shapes.map((shape) => shape!.turned)).toEqual([true, true, true]);
      // What is remembered of the holder is read again once, not once a view.
      // Each view then reads the holder as it measures itself.
      expect(asked.filter((at) => at === holder)).toHaveLength(1 + 3);
    });

    it('sees a turn that a class written further up gives what the view is in', () => {
      const outer = node(null);
      const holder = node(outer);
      const element = node(holder, true);
      const { shapes } = mount([element]);
      expect(shapes[0]!.turned).toBe(false);
      // `.flipped .holder { transform: rotate(…) }`: the class goes on the
      // outer element, and the holder is what turns.
      styles.set(holder, { transform: TURN });
      act(() => written([{ target: outer, attributeName: 'class' }]));
      expect(shapes[0]!.turned).toBe(true);
    });

    it('sees a turn taken off at once after a transition gave it', () => {
      const holder = node(null);
      const element = node(holder, true);
      const { shapes } = mount([element]);
      styles.set(holder, { transform: TURN });
      act(() => heard.transitionend![0]!({ target: holder }));
      expect(shapes[0]!.turned).toBe(true);
      // What was remembered of the holder is from before the transition. A
      // style that sets it upright must still count as a change.
      styles.set(holder, {});
      act(() => written([{ target: holder, attributeName: 'style' }]));
      expect(shapes[0]!.turned).toBe(false);
    });

    it('loses no change that was waiting when another view leaves', () => {
      const outer = node(null);
      const holders = [node(outer), node(outer)];
      const elements = holders.map((holder) => node(holder, true));
      const { shapes, renderers } = mount(elements);
      expect(shapes[1]!.turned).toBe(false);
      // In one breath: the second holder is turned, and the first view goes.
      // The observer has seen the write and has not told of it yet.
      styles.set(holders[1]!, { transform: TURN });
      pending.push({ target: holders[1], attributeName: 'style' });
      act(() => renderers[0]!.unmount());
      expect(pending).toHaveLength(0);
      expect(shapes[1]!.turned).toBe(true);
    });
  });

  it('finds a corner that is given two radii', () => {
    corners('12px');
    style.borderTopLeftRadius = '40px 12px';
    expect(measure(200, 100)!.elliptical).toBe(true);
    style.borderTopLeftRadius = '40px 40px';
    expect(measure(200, 100)!.elliptical).toBe(false);
  });
});

describe('useLensFilter', () => {
  const look = GLASS_LOOKS.clear.light;
  let id: string | null;

  function Probe({ shape }: { shape: LensShape | null }) {
    id = useLensFilter(shape, look);
    return null;
  }

  const sheet = (width: number, height: number): LensShape => ({
    width,
    height,
    radii: [34, 34, 34, 34],
  });

  beforeEach(() => {
    jest.useFakeTimers();
    acquire.mockReset();
    acquire.mockImplementation((spec) => ({
      id: `lens-${spec.shape.width}x${spec.shape.height}-${spec.shape.radii[0]}`,
      release: jest.fn(),
    }));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('draws no lens once the page refuses data images', () => {
    const release = jest.fn();
    acquire.mockImplementation(() => ({ id: 'lens', release }));
    mockDataImageAnswers.length = 0;
    act(() => {
      TestRenderer.create(<Probe shape={sheet(300, 180)} />);
    });
    // Until the page has answered, the glass goes ahead with its lens.
    expect(id).toBe('lens');
    act(() => {
      for (const answer of mockDataImageAnswers) answer(false);
    });
    expect(id).toBeNull();
    // The filter it had is let go a moment later, as on any change.
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(release).toHaveBeenCalledTimes(1);
    expect(acquire).toHaveBeenCalledTimes(1);
  });

  it('keeps its lens when the page allows data images', () => {
    mockDataImageAnswers.length = 0;
    act(() => {
      TestRenderer.create(<Probe shape={sheet(300, 180)} />);
    });
    act(() => {
      for (const answer of mockDataImageAnswers) answer(true);
      jest.advanceTimersByTime(1000);
    });
    expect(id).toBe('lens-300x180-34');
    expect(acquire).toHaveBeenCalledTimes(1);
  });

  it('makes the filter of a first shape at once', () => {
    act(() => {
      TestRenderer.create(<Probe shape={sheet(1400, 850)} />);
    });
    expect(id).toBe('lens-1400x850-34');
    expect(acquire).toHaveBeenCalledTimes(1);
  });

  it('keeps its filter while the glass changes size, and makes one when it rests', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Probe shape={sheet(1400, 850)} />);
    });
    // A sheet that shrinks by 1 px a frame for 30 frames.
    for (let step = 1; step <= 30; step++) {
      act(() => {
        renderer.update(<Probe shape={sheet(1400 - step, 850)} />);
        jest.advanceTimersByTime(16);
      });
      expect(id).toBe('lens-1400x850-34');
    }
    expect(acquire).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(id).toBe('lens-1370x850-34');
    expect(acquire).toHaveBeenCalledTimes(2);
  });

  it('makes the lens again without waiting once a side is a fifth off', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    const pill = (width: number): LensShape => ({
      width,
      height: 56,
      radii: [28, 28, 28, 28],
    });
    act(() => {
      renderer = TestRenderer.create(<Probe shape={pill(56)} />);
    });
    // A pill that grows from 56 to 296 px, 8 px a frame.
    for (let width = 64; width <= 296; width += 8) {
      act(() => {
        renderer.update(<Probe shape={pill(width)} />);
        jest.advanceTimersByTime(16);
      });
      // The map in use is never stretched by more than a fifth.
      const made = Number(/lens-(\d+)x/.exec(id!)![1]);
      expect(width / made).toBeLessThanOrEqual(1.2 + 8 / made);
    }
    // And far fewer lenses than the 30 sizes it went through.
    expect(acquire.mock.calls.length).toBeGreaterThan(3);
    expect(acquire.mock.calls.length).toBeLessThan(14);
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(id).toBe('lens-296x56-28');
  });

  it('does not wait when only the corners change', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Probe shape={sheet(300, 200)} />);
    });
    act(() => {
      renderer.update(
        <Probe shape={{ width: 300, height: 200, radii: [8, 8, 8, 8] }} />
      );
    });
    expect(id).toBe('lens-300x200-8');
  });

  it('lets go of its filter when the shape is gone', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Probe shape={sheet(300, 200)} />);
    });
    const handle = acquire.mock.results[0]!.value as { release: jest.Mock };
    act(() => {
      renderer.update(<Probe shape={null} />);
    });
    expect(id).toBeNull();
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(handle.release).toHaveBeenCalledTimes(1);
  });
});

describe('useGlassPress', () => {
  it('places the light in the px of the view, inside its border, also when the view is scaled', () => {
    const listeners: Record<string, (event: object) => void> = {};
    const written: Record<string, string> = {};
    const element = {
      // Laid out 100 by 50 px with a border of 2 px, and drawn twice as large.
      offsetWidth: 100,
      offsetHeight: 50,
      clientLeft: 2,
      clientTop: 2,
      getBoundingClientRect: () => ({
        left: 10,
        top: 20,
        width: 200,
        height: 100,
      }),
      style: {
        setProperty: (name: string, value: string) => {
          written[name] = value;
        },
      },
      addEventListener: (type: string, listener: (event: object) => void) => {
        listeners[type] = listener;
      },
      removeEventListener: () => {},
    };
    let pressed = false;
    function Probe() {
      const ref = useRef(element);
      pressed = useGlassPress(ref, true);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Probe />);
    });
    // The middle of the view as the page shows it.
    act(() => listeners.pointerdown!({ clientX: 110, clientY: 70 }));
    expect(pressed).toBe(true);
    expect(written).toEqual({
      '--rnblur-press-x': '48.0px',
      '--rnblur-press-y': '23.0px',
    });
    act(() => renderer.unmount());
  });

  it('puts the light in the middle of a view that is turned', () => {
    const listeners: Record<string, (event: object) => void> = {};
    const written: Record<string, string> = { '--rnblur-press-x': '4.0px' };
    const element = {
      nodeType: 1,
      parentNode: null,
      offsetWidth: 100,
      offsetHeight: 50,
      clientLeft: 0,
      clientTop: 0,
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 106,
        height: 106,
      }),
      style: {
        setProperty: (name: string, value: string) => {
          written[name] = value;
        },
        removeProperty: (name: string) => {
          delete written[name];
        },
      },
      addEventListener: (type: string, listener: (event: object) => void) => {
        listeners[type] = listener;
      },
      removeEventListener: () => {},
    };
    page.getComputedStyle = () => ({
      transform: 'matrix(0.7071, 0.7071, -0.7071, 0.7071, 0, 0)',
    });
    function Probe() {
      const ref = useRef(element);
      useGlassPress(ref, true);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Probe />);
    });
    try {
      // Its box on the page cannot be mapped back to the view: no place is
      // written, and the gradient is in the middle without one.
      act(() => listeners.pointerdown!({ clientX: 80, clientY: 20 }));
      act(() => listeners.pointermove!({ clientX: 60, clientY: 30 }));
      expect(written).toEqual({});
    } finally {
      delete page.getComputedStyle;
      act(() => renderer.unmount());
    }
  });
});
