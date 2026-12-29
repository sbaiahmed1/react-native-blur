/**
 * LiquidGlassContainer where glass does not merge: with no browser to detect,
 * as during server-side rendering and in any engine without the lens.
 */
import React, { createRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { LiquidGlassContainer } from '../LiquidGlassContainer.web';
import type { LiquidGlassContainerRef } from '../LiquidGlassContainer.web';
import { LiquidGlassView } from '../LiquidGlassView.web';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = (element: React.ReactElement) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer;
};

const stylesOf = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root
    .findAllByType(View)
    .map((view) => StyleSheet.flatten(view.props.style) ?? {});

describe('LiquidGlassContainer (web) without the lens', () => {
  it('is one plain View around its children', () => {
    const ref = createRef<LiquidGlassContainerRef>();
    const renderer = render(
      <LiquidGlassContainer
        ref={ref}
        spacing={24}
        testID="container"
        style={{ flexDirection: 'row' }}
      >
        <Text>one</Text>
        <Text>two</Text>
      </LiquidGlassContainer>
    );
    const views = renderer.root.findAllByType(View);
    expect(views).toHaveLength(1);
    expect(views[0]?.props.testID).toBe('container');
    expect(views[0]?.props).not.toHaveProperty('spacing');
    expect(StyleSheet.flatten(views[0]?.props.style)).toEqual({
      flexDirection: 'row',
    });
    expect(renderer.root.findAllByType(Text)).toHaveLength(2);
  });

  it('leaves the glass views inside it as they are outside', () => {
    const glass = (
      <LiquidGlassView glassTintColor="#007AFF" style={{ borderRadius: 26 }}>
        <Text>glass</Text>
      </LiquidGlassView>
    );
    const outside = stylesOf(render(glass));
    const inside = stylesOf(
      render(<LiquidGlassContainer spacing={24}>{glass}</LiquidGlassContainer>)
    );
    // The container's own View, then the same views with the same styles.
    expect(inside.slice(1)).toEqual(outside);
  });

  it('keeps its children mounted when its props change', () => {
    const mounts = jest.fn();
    function Child() {
      React.useEffect(() => {
        mounts();
      }, []);
      return <Text>child</Text>;
    }
    const renderer = render(
      <LiquidGlassContainer spacing={0}>
        <Child />
      </LiquidGlassContainer>
    );
    act(() => {
      renderer.update(
        <LiquidGlassContainer spacing={40}>
          <Child />
        </LiquidGlassContainer>
      );
    });
    expect(mounts).toHaveBeenCalledTimes(1);
  });
});
