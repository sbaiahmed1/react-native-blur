/**
 * LiquidGlassView where the browser draws the lens: what the view itself
 * draws around the lens filter. The filter and the shape are covered by
 * their own tests, and no page is here to measure, so the glass is flat.
 */
import { StyleSheet, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { LiquidGlassView } from '../LiquidGlassView.web';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('../glassSupport.web', () => ({
  ...jest.requireActual('../glassSupport.web'),
  useGlassRoute: () => 'backdrop',
}));

// What the view measures of itself: nothing, as with no page, unless a test
// says otherwise. Named `mock…` so the factory may use it.
let mockShape: {
  width: number;
  height: number;
  radii: [number, number, number, number];
  elliptical: boolean;
  turned?: boolean;
} | null = null;

/** The shapes the view asked a lens filter for. */
const mockLensShapes: unknown[] = [];

jest.mock('../glassView.web', () => ({
  ...jest.requireActual('../glassView.web'),
  useGlassShape: () => mockShape,
  useLensFilter: (shape: unknown) => {
    mockLensShapes.push(shape);
    return null;
  },
}));

afterEach(() => {
  mockShape = null;
  mockLensShapes.length = 0;
});

const layers = (element: React.ReactElement) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  const styles = renderer.root
    .findAllByType(View)
    .map(
      (view) =>
        (StyleSheet.flatten(view.props.style) ?? {}) as Record<string, unknown>
    );
  act(() => renderer.unmount());
  return styles;
};

it('draws a tint only CSS can read as a flat layer over the glass', () => {
  const styles = layers(
    <LiquidGlassView
      glassTintColor="var(--brand)"
      glassOpacity={0.4}
      style={{ borderRadius: 20 }}
    />
  );
  const tint = styles.filter(
    (style) => style.backgroundColor === 'var(--brand)'
  );
  expect(tint).toHaveLength(1);
  expect(tint[0]).toMatchObject({
    opacity: 0.4,
    pointerEvents: 'none',
    borderRadius: 20,
  });
});

it('draws no such layer for a tint the lens filter takes, or for none', () => {
  for (const colour of ['#0A84FF', 'clear', undefined]) {
    const styles = layers(<LiquidGlassView glassTintColor={colour} />);
    expect(
      styles.filter((style) => style.backgroundColor === colour && colour)
    ).toHaveLength(0);
  }
  // The tint the filter takes is flat until the filter is in the page, in
  // its own colour and not as the text that was given.
  const blue = layers(<LiquidGlassView glassTintColor="#0A84FF" />).filter(
    (style) => typeof style.backgroundColor === 'string'
  );
  expect(blue.map((style) => style.backgroundColor)).toEqual([
    expect.stringMatching(/^rgb\(/),
  ]);
});

it('rounds the layers inside a border by the corners measured there', () => {
  // A corner of 24 px with a border of 10 px is 14 px inside the border.
  mockShape = {
    width: 180,
    height: 80,
    radii: [14, 14, 14, 14],
    elliptical: false,
  };
  const styles = layers(
    <LiquidGlassView
      glassTintColor="var(--brand)"
      style={{ borderRadius: 24, borderWidth: 10 }}
    />
  );
  const inner = styles.filter((style) => style.pointerEvents === 'none');
  expect(inner.length).toBeGreaterThanOrEqual(3);
  for (const style of inner) {
    expect(style.borderTopLeftRadius).toBe(14);
    expect(style.borderBottomRightRadius).toBe(14);
    expect(style.borderRadius).toBeUndefined();
  }
});

it("keeps the view's own corners where the lens does not follow them", () => {
  mockShape = {
    width: 180,
    height: 80,
    radii: [40, 40, 40, 40],
    elliptical: true,
  };
  const styles = layers(
    <LiquidGlassView
      glassTintColor="var(--brand)"
      style={{ borderRadius: '50%' }}
    />
  );
  const inner = styles.filter((style) => style.pointerEvents === 'none');
  expect(inner.length).toBeGreaterThanOrEqual(2);
  for (const style of inner) expect(style.borderRadius).toBe('50%');
});

it('asks for no lens for a view that is turned, and for one that is upright', () => {
  mockShape = {
    width: 120,
    height: 120,
    radii: [16, 16, 16, 16],
    elliptical: false,
    turned: true,
  };
  layers(
    <LiquidGlassView
      style={{ borderRadius: 16, transform: [{ rotate: '45deg' }] }}
    />
  );
  expect(mockLensShapes.length).toBeGreaterThan(0);
  // The browser runs the lens over an upright box: a turned view is flat.
  expect(mockLensShapes.every((shape) => shape === null)).toBe(true);

  mockLensShapes.length = 0;
  mockShape = { ...mockShape, turned: false };
  layers(<LiquidGlassView style={{ borderRadius: 16 }} />);
  expect(mockLensShapes[mockLensShapes.length - 1]).toBe(mockShape);
});

it('stays out of a merged shape with a tint only CSS can read', () => {
  const { GlassGroupContext } = require('../glassGroupLayers.web');
  const added: unknown[] = [];
  const group = {
    subscribe: () => () => {},
    clusterOf: () => null,
    isMerged: () => false,
    add: (_token: object, info: unknown) => {
      added.push(info);
      return () => {};
    },
  };
  mockShape = {
    width: 52,
    height: 52,
    radii: [26, 26, 26, 26],
    elliptical: false,
  };
  const inGroup = (colour: string) => {
    added.length = 0;
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <GlassGroupContext.Provider value={group}>
          <LiquidGlassView glassTintColor={colour} />
        </GlassGroupContext.Provider>,
        { createNodeMock: () => ({}) }
      );
    });
    act(() => renderer.unmount());
    return added.length;
  };
  // A merged shape draws its tints from numbers, which `var()` does not give.
  expect(inGroup('var(--brand)')).toBe(0);
  expect(inGroup('#0A84FF')).toBe(1);
});
