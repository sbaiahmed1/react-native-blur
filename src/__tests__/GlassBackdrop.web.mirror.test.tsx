/**
 * The backdrop layer on the mirror route, with the mirror itself replaced by
 * a handle the test drives.
 */
import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { GlassBackdrop, pageTint } from '../GlassBackdrop.web';
import { GLASS_LOOKS } from '../glassLook';
import type { MirrorState } from '../glassMirror.web';
import { readTint } from '../glassTint.web';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Named `mock…` so the factory below may use them.
let mockReport: ((state: MirrorState) => void) | null = null;
const mockPrime = jest.fn();
const mockSetRoom = jest.fn();
const mockDestroy = jest.fn();

jest.mock('../glassMirror.web', () => ({
  ...jest.requireActual('../glassMirror.web'),
  mountMirror: (
    _anchor: unknown,
    _host: unknown,
    onState: (state: MirrorState) => void
  ) => {
    mockReport = onState;
    return {
      prime: mockPrime,
      setShrink() {},
      setRoom: mockSetRoom,
      destroy: mockDestroy,
    };
  },
}));

jest.mock('../glassMirrorFilter.web', () => ({
  ...jest.requireActual('../glassMirrorFilter.web'),
  acquireScaledFilter: (id: string) => ({
    id: `${id}-scaled`,
    isNew: false,
    release() {},
  }),
}));

const look = GLASS_LOOKS.regular.light;
const tint = readTint('#0B0B0F', 1, look.tint)!;

/** Every layer a test put up, taken down again after it. */
let mounted: TestRenderer.ReactTestRenderer[] = [];

// The preset mocks View as a class, so the layer's refs hold that class's
// instance and the mirror is mounted with no `createNodeMock`.
const create = (layer: ReactElement) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(layer);
  });
  mounted.push(renderer);
  return renderer;
};

const render = (filterId: string | null, withTint = true) =>
  create(
    <GlassBackdrop
      route="mirror"
      look={look}
      blur={0.6}
      flatBlur={12}
      scheme="light"
      filterId={filterId}
      tint={withTint ? tint : null}
      radii={{}}
    />
  );

/** The flat tint layers that show: views of the tint's colour. */
const tintLayers = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root
    .findAllByType(View)
    .map((view) => StyleSheet.flatten(view.props.style) ?? {})
    .filter(
      (style) =>
        style.backgroundColor ===
          `rgb(${pageTint(tint, look, 'light').join(', ')})` &&
        style.opacity !== 0
    );

const report = (state: MirrorState) => act(() => mockReport!(state));

beforeEach(() => {
  mockReport = null;
  mockPrime.mockClear();
  mockDestroy.mockClear();
});

afterEach(() => {
  // A layer left up keeps asking for its scaled filter, on a timer.
  for (const renderer of mounted) act(() => renderer.unmount());
  mounted = [];
});

it('draws the tint flat until the copy that carries it shows', () => {
  const renderer = render('lens-1');
  expect(mockPrime).toHaveBeenCalledTimes(1);
  expect(tintLayers(renderer)).toHaveLength(1);
  expect(tintLayers(renderer)[0]!.opacity).toBe(1);
  report('live');
  expect(tintLayers(renderer)).toHaveLength(0);
});

it('draws the tint flat over the blur of a backdrop too large to copy', () => {
  const renderer = render('lens-1');
  report('live');
  report('failed');
  expect(tintLayers(renderer)).toHaveLength(1);
  // A mirror that comes back takes the tint into its filter again.
  report('live');
  expect(tintLayers(renderer)).toHaveLength(0);
});

it('leaves the tint to the view while there is no lens filter, and draws none without a tint', () => {
  expect(tintLayers(render(null))).toHaveLength(0);
  const plain = render('lens-1', false);
  report('failed');
  expect(tintLayers(plain)).toHaveLength(0);
});

it('tells the mirror the room of a frosted layer before the first copy', () => {
  mockPrime.mockClear();
  mockSetRoom.mockClear();
  create(
    <GlassBackdrop
      route="mirror"
      look={look}
      blur={0.6}
      flatBlur={12}
      scheme="light"
      filterId="lens"
      radii={{}}
      mask="url(data:image/png;base64,AAAA)"
      pad={34}
    />
  );
  // The first copy is refused for a glass past the largest area, and that
  // area must not include the room, so the room comes first.
  expect(mockSetRoom).toHaveBeenCalledWith(34);
  expect(mockSetRoom.mock.invocationCallOrder[0]).toBeLessThan(
    mockPrime.mock.invocationCallOrder[0]!
  );
});

it('tells the mirror there is no room around a layer that keeps to the glass', () => {
  mockSetRoom.mockClear();
  render('lens');
  expect(mockSetRoom).toHaveBeenCalledWith(0);
  expect(mockSetRoom).not.toHaveBeenCalledWith(34);
});

it('tells the mirror the room its caller made around a merged shape', () => {
  mockPrime.mockClear();
  mockSetRoom.mockClear();
  const renderer = create(
    <GlassBackdrop
      route="mirror"
      look={look}
      blur={0.6}
      flatBlur={12}
      scheme="light"
      filterId="lens"
      radii={{}}
      mask="url(data:image/png;base64,AAAA)"
      maskBox={{ left: 34, top: 34, width: 200, height: 60 }}
      room={34}
      opacity={0.5}
    />
  );
  // The layer is not moved out: its caller made it larger already.
  expect(mockSetRoom).toHaveBeenCalledWith(34);
  expect(mockSetRoom.mock.invocationCallOrder[0]).toBeLessThan(
    mockPrime.mock.invocationCallOrder[0]!
  );
  const anchor = StyleSheet.flatten(
    renderer.root.findAllByType(View)[0]!.props.style
  ) as Record<string, unknown>;
  expect(anchor.left).toBe(0);
  // A view that fades takes its glass with it.
  expect(anchor.opacity).toBe(0.5);
});

it('mounts its mirror on the layer and takes it away when the layer goes', () => {
  const renderer = render('lens-1');
  // The mirror was given the two views of the layer: it reports to this one.
  expect(mockReport).not.toBeNull();
  expect(mockPrime).toHaveBeenCalledTimes(1);
  expect(mockDestroy).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  expect(mockDestroy).toHaveBeenCalledTimes(1);
  mounted = mounted.filter((other) => other !== renderer);
});

it('sets the fade before it shows the copy again', () => {
  const renderer = render('lens-1', false);
  const writes: string[] = [];
  report('live');
  report('paused');
  // The refs hold the instances of the views, which have no style here.
  for (const view of renderer.root.findAllByType(View)) {
    Object.assign(view.instance as object, {
      style: {
        setProperty: (name: string, value: string) =>
          writes.push(`${name}: ${value}`),
      },
    });
  }
  report('live');
  expect(writes).toEqual([
    expect.stringMatching(/^transition: opacity/),
    'opacity: 1',
  ]);
});

it('blurs the page while a scroll lasts and fades the copy back over it', () => {
  const renderer = render('lens-1');
  const styles = () =>
    renderer.root
      .findAllByType(View)
      .map(
        (view) =>
          (StyleSheet.flatten(view.props.style) ?? {}) as Record<
            string,
            unknown
          >
      );
  const anchor = () => styles()[0]!;
  const copy = () => styles().find((style) => style.willChange)!;
  report('live');
  expect(anchor().backdropFilter).toBeUndefined();
  expect(tintLayers(renderer)).toHaveLength(0);

  report('paused');
  expect(anchor().backdropFilter).toContain('blur(12px)');
  expect(copy().opacity).toBe(0);
  expect(copy().transition).toBe('none');
  expect(tintLayers(renderer)).toHaveLength(1);

  // The blur and the tint stay below while the copy fades in.
  jest.useFakeTimers();
  report('live');
  expect(anchor().backdropFilter).toContain('blur(12px)');
  expect(copy().opacity).toBe(1);
  expect(copy().transition).toContain('opacity');
  expect(tintLayers(renderer)).toHaveLength(1);

  // Then they go, or they would show through a page that is not solid.
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  jest.useRealTimers();
  expect(anchor().backdropFilter).toBeUndefined();
  expect(copy().opacity ?? 1).toBe(1);
  expect(tintLayers(renderer)).toHaveLength(0);
});
