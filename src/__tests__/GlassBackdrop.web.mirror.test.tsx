/**
 * The backdrop layer on the mirror route, with the mirror itself replaced by
 * a handle the test drives.
 */
import { StyleSheet, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { GlassBackdrop } from '../GlassBackdrop.web';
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
      destroy() {},
    };
  },
}));

const look = GLASS_LOOKS.regular.light;
const tint = readTint('#0B0B0F', 1, look.tint)!;

const render = (filterId: string | null, withTint = true) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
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
  });
  return renderer;
};

/** The flat tint layers the backdrop draws: views of the tint's colour. */
const tintLayers = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root
    .findAllByType(View)
    .map((view) => StyleSheet.flatten(view.props.style) ?? {})
    .filter(
      (style) =>
        style.backgroundColor === `rgb(${tint.flat.slice(0, 3).join(', ')})`
    );

const report = (state: MirrorState) => act(() => mockReport!(state));

beforeEach(() => {
  mockReport = null;
  mockPrime.mockClear();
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
  act(() => {
    TestRenderer.create(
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
  });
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
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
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
  });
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
