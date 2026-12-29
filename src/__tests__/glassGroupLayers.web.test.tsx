/**
 * The layers a merged shape is drawn with: what they take from the shape the
 * group measured.
 */
import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import type { GlassBackdropProps } from '../GlassBackdrop.web';
import type { GlassCluster } from '../glassGroup.web';
import { GlassGroupContext, useGlassGroupPiece } from '../glassGroupLayers.web';
import { GLASS_LOOKS } from '../glassLook';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const look = GLASS_LOOKS.regular.light;
const image = { data: new Uint8ClampedArray(4), width: 1, height: 1 };

/** A shape of 200 by 60 px whose backdrop layer reaches 34 px past it. */
const shape = (over: Partial<GlassCluster>): GlassCluster => ({
  look,
  opacity: 1,
  zIndex: null,
  blur: 1.2,
  fixed: false,
  filterId: 'lens',
  tint: null,
  backdrop: { x: -34, y: -34, width: 268, height: 128 },
  layer: { x: 0, y: 0, width: 200, height: 60 },
  mask: 'url(data:image/png;base64,AAAA)',
  light: image,
  lit: { x: -8, y: -8, width: 216, height: 76 },
  around: { x: -40, y: -40, width: 280, height: 140 },
  shadow: image,
  ...over,
});

function Piece() {
  const ref = useRef(null);
  return useGlassGroupPiece(ref, null, look, null).layers;
}

function layers(cluster: GlassCluster) {
  const group = {
    subscribe: () => () => {},
    clusterOf: () => cluster,
    isMerged: () => true,
    add: () => () => {},
  };
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <GlassGroupContext.Provider value={group as never}>
        <Piece />
      </GlassGroupContext.Provider>
    );
  });
  const style = (node: TestRenderer.ReactTestInstance) =>
    (StyleSheet.flatten(node.props.style) ?? {}) as Record<string, unknown>;
  return {
    // The backdrop layer is a memo: found by what it is given.
    backdrop: renderer.root.findAll(
      (node) => node.props.filterId === 'lens' && 'maskBox' in node.props
    )[0]!.props as GlassBackdropProps,
    wrapper: style(renderer.root.findAllByType(View)[0]!),
    canvases: renderer.root.findAllByType('canvas' as never).map(style),
  };
}

it('leaves the layers of solid, unstacked pieces as they are', () => {
  const { backdrop, wrapper, canvases } = layers(shape({}));
  expect(backdrop.opacity).toBe(1);
  expect(wrapper.zIndex).toBeUndefined();
  expect(wrapper.opacity).toBeUndefined();
  expect(canvases).toHaveLength(2);
  for (const canvas of canvases) {
    expect(canvas.opacity).toBeUndefined();
    expect(canvas.zIndex).toBeUndefined();
  }
});

it('fades the glass with pieces that fade', () => {
  const { backdrop, wrapper, canvases } = layers(shape({ opacity: 0.3 }));
  // On the layer that reads the backdrop, never on the wrapper above it:
  // an element with an opacity cuts what is inside it off from the backdrop.
  expect(backdrop.opacity).toBe(0.3);
  expect(wrapper.opacity).toBeUndefined();
  expect(canvases.map((canvas) => canvas.opacity)).toEqual([0.3, 0.3]);
});

it('stacks the glass with pieces that are raised', () => {
  const { wrapper, canvases } = layers(shape({ zIndex: 5 }));
  expect(wrapper.zIndex).toBe(5);
  expect(canvases.map((canvas) => canvas.zIndex)).toEqual([5, 5]);
});

it('tells the backdrop layer how far it reaches past the shape', () => {
  expect(layers(shape({})).backdrop.room).toBe(34);
  // The least on any side: a layer may be rounded out to whole cells.
  expect(
    layers(shape({ backdrop: { x: -34, y: -36, width: 270, height: 132 } }))
      .backdrop.room
  ).toBe(34);
  expect(
    layers(shape({ backdrop: { x: 0, y: 0, width: 200, height: 60 } })).backdrop
      .room
  ).toBe(0);
});
