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
