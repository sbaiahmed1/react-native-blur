/**
 * What a glass that changes on every frame shows on the mirror route, where
 * a new mask and a new lens filter need a frame before Safari can draw them.
 */
import { useRef } from 'react';
import { View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { GlassBackdrop } from '../GlassBackdrop.web';
import type { GlassCluster } from '../glassGroup.web';
import { GlassGroupContext, useGlassGroupPiece } from '../glassGroupLayers.web';
import { GLASS_LOOKS } from '../glassLook';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let mockRoute = 'mirror';
jest.mock('../glassSupport.web', () => ({
  ...jest.requireActual('../glassSupport.web'),
  useGlassRoute: () => mockRoute,
}));
jest.mock('../glassMirror.web', () => ({
  ...jest.requireActual('../glassMirror.web'),
  mountMirror: () => null,
}));

/** The scaled filters in the page, by how many hold them. */
const mockHeld = new Map<string, number>();
jest.mock('../glassMirrorFilter.web', () => ({
  ...jest.requireActual('../glassMirrorFilter.web'),
  acquireScaledFilter: (id: string) => {
    const isNew = !mockHeld.has(id);
    mockHeld.set(id, (mockHeld.get(id) ?? 0) + 1);
    return {
      id: `${id}-scaled`,
      isNew,
      release: () => {
        const left = mockHeld.get(id)! - 1;
        if (left) mockHeld.set(id, left);
        else mockHeld.delete(id);
      },
    };
  },
}));

let frames = new Map<number, () => void>();
let lastFrame = 0;
const realFrame = globalThis.requestAnimationFrame;
const realCancel = globalThis.cancelAnimationFrame;
const frame = () =>
  act(() => {
    const due = frames;
    frames = new Map();
    for (const run of due.values()) run();
  });

beforeEach(() => {
  mockRoute = 'mirror';
  frames = new Map();
  mockHeld.clear();
  globalThis.requestAnimationFrame = ((run: () => void) => {
    lastFrame += 1;
    frames.set(lastFrame, run);
    return lastFrame;
  }) as never;
  globalThis.cancelAnimationFrame = ((id: number) =>
    frames.delete(id)) as never;
});
afterEach(() => {
  globalThis.requestAnimationFrame = realFrame;
  globalThis.cancelAnimationFrame = realCancel;
});

const look = GLASS_LOOKS.regular.light;
const image = { data: new Uint8ClampedArray(4), width: 1, height: 1 };
const box = { x: 0, y: 0, width: 60, height: 60 };
const shape = (name: string): GlassCluster => ({
  look,
  opacity: 1,
  zIndex: null,
  blur: 1.2,
  fixed: false,
  filterId: name,
  tint: null,
  backdrop: box,
  layer: box,
  mask: `url(${name})`,
  light: image,
  lit: box,
  around: box,
  shadow: image,
});

/** Whether the piece draws no glass of its own, as of its last render. */
let yielded = false;
function Piece() {
  const { merged: joined, layers } = useGlassGroupPiece(
    useRef(null),
    null,
    look,
    null
  );
  yielded = joined;
  return layers;
}

function merged(first: GlassCluster | null) {
  let current = first;
  const listeners = new Set<() => void>();
  const group = {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clusterOf: () => current,
    isMerged: () => current !== null,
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
  return {
    set: (next: GlassCluster | null) =>
      act(() => {
        current = next;
        for (const listener of [...listeners]) listener();
      }),
    drawn: () =>
      renderer.root
        .findAll((node) => 'maskBox' in node.props && 'route' in node.props)
        .slice(0, 1)
        .map((node) => node.props.mask as string)[0] ?? null,
    loading: () =>
      renderer.root
        .findAll((node) => (node.type as unknown) === 'div')
        .map((node) => node.props.style.maskImage as string | undefined)[0] ??
      null,
    unmount: () => act(() => renderer.unmount()),
  };
}

it('draws a shape a frame after its mask, and the piece its own glass until then', () => {
  const glass = merged(null);
  glass.set(shape('one'));
  expect([glass.drawn(), yielded]).toEqual([null, false]);
  frame();
  expect([glass.drawn(), yielded]).toEqual(['url(one)', true]);
  glass.set(shape('two'));
  expect([glass.drawn(), glass.loading()]).toEqual(['url(one)', 'url(two)']);
  frame();
  expect([glass.drawn(), glass.loading()]).toEqual(['url(two)', null]);
  glass.unmount();
});

it('keeps a shape that joined another for that frame too', () => {
  const glass = merged(shape('one'));
  glass.set(null);
  expect([glass.drawn(), yielded]).toEqual(['url(one)', true]);
  frame();
  expect([glass.drawn(), yielded]).toEqual([null, false]);
  // It parts again: drawn when the others are.
  glass.set(shape('two'));
  expect(glass.drawn()).toBeNull();
  frame();
  expect(glass.drawn()).toBe('url(two)');
  glass.unmount();
});

it('draws a new shape at once on the backdrop route', () => {
  mockRoute = 'backdrop';
  const glass = merged(shape('one'));
  glass.set(shape('two'));
  expect([glass.drawn(), glass.loading()]).toEqual(['url(two)', null]);
  glass.unmount();
});

it('names a new lens a frame after it is in the page, on every frame of a change', () => {
  const glass = (filterId: string | null) => (
    <GlassBackdrop
      route="mirror"
      look={look}
      blur={1.2}
      flatBlur={12}
      scheme="light"
      filterId={filterId}
      tint={null}
      radii={{}}
    />
  );
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(glass('a'));
  });
  const lens = () =>
    renderer.root
      .findAllByType(View)
      .flatMap((view) => [view.props.style].flat(3))
      .map((style) => (style as { filter?: string } | null)?.filter)
      .find((filter) => filter);
  expect(lens()).not.toContain('url(');
  frame();
  expect(lens()).toContain('#a-scaled');
  for (const [next, last] of ['ba', 'cb', 'dc']) {
    act(() => renderer.update(glass(next!)));
    expect(lens()).toContain(`#${last}-scaled`);
    expect(mockHeld.has(last!)).toBe(true);
    frame();
    expect(lens()).toContain(`#${next}-scaled`);
    expect([...mockHeld.keys()]).toEqual([next]);
  }
  act(() => renderer.unmount());
  expect(mockHeld.size).toBe(0);
});
