import { useRef } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { acquireLensFilter } from '../glassFilter.web';
import { GLASS_LOOKS } from '../glassLook';
import { useGlassShape, useLensFilter } from '../glassView.web';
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
    act(() => {
      TestRenderer.create(
        <Probe element={{ clientWidth: width, clientHeight: height }} />
      );
    });
    return seen;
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
    });
  });

  it('reads a percentage on a square as a circle', () => {
    corners('50%');
    expect(measure(80, 80)).toEqual({
      width: 80,
      height: 80,
      radii: [40, 40, 40, 40],
      elliptical: false,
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
    });
    // Borders that are not equal make the border box another shape.
    style.borderLeftWidth = '0px';
    style.borderRightWidth = '0px';
    expect(measure(80, 80)!.elliptical).toBe(true);
  });

  it('finds the ellipse a percentage gives on a view that is not square', () => {
    // CSS clips 200 by 100 px with `50%` to an ellipse: 100 px across each
    // corner and 50 px down. A stadium lens would not follow it.
    corners('50%');
    const shape = measure(200, 100)!;
    expect(shape.elliptical).toBe(true);
    expect(shape.radii).toEqual([50, 50, 50, 50]);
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
