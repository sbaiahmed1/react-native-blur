/**
 * The bottom layer of the glass where the lens filters the real backdrop
 * (Chromium): what it asks the browser for.
 */
import { StyleSheet, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { GlassBackdrop } from '../GlassBackdrop.web';
import type { GlassBackdropProps } from '../GlassBackdrop.web';
import { GLASS_LOOKS } from '../glassLook';
import { frostReach, toneCss } from '../glassTone';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const CLEAR = GLASS_LOOKS.clear.light;
const REGULAR = GLASS_LOOKS.regular.dark;
const RADII = { borderRadius: 24 };

function layer(props: Partial<GlassBackdropProps>) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <GlassBackdrop
        route="backdrop"
        look={CLEAR}
        blur={1.2}
        flatBlur={1.2}
        scheme="light"
        filterId="rnblur-lens-a"
        radii={RADII}
        {...props}
      />
    );
  });
  const views = renderer.root.findAllByType(View);
  expect(views).toHaveLength(1);
  return StyleSheet.flatten(views[0]!.props.style) as Record<string, unknown>;
}

describe('GlassBackdrop on the backdrop route', () => {
  it('blurs the backdrop and then bends it', () => {
    const style = layer({});
    expect(style.backdropFilter).toBe('blur(1.2px) url(#rnblur-lens-a)');
    expect(style.WebkitBackdropFilter).toBe(style.backdropFilter);
    // The filter draws the colour of the glass: no veil over it.
    expect(style.backgroundColor).toBeUndefined();
    expect(style.borderRadius).toBe(24);
    expect(style.pointerEvents).toBe('none');
  });

  it('is flat with the glass colour from CSS until the filter is there', () => {
    const style = layer({ filterId: null });
    expect(style.backdropFilter).toBe(`blur(1.2px) ${toneCss(CLEAR.tone)}`);
    expect(style.backdropFilter).not.toContain('url(');
  });

  it('takes an opacity on the layer that reads the backdrop, and none at 1', () => {
    const faded = layer({ opacity: 0.4 });
    expect(faded.opacity).toBe(0.4);
    // The same element filters the backdrop: one above it would cut it off.
    expect(faded.backdropFilter).toBe('blur(1.2px) url(#rnblur-lens-a)');
    expect(layer({}).opacity).toBeUndefined();
    expect(layer({ opacity: 1 }).opacity).toBeUndefined();
  });

  it('uses the blur it is given, not one of its own', () => {
    expect(layer({ look: REGULAR, blur: 3.3 }).backdropFilter).toBe(
      'blur(3.3px) url(#rnblur-lens-a)'
    );
  });

  it('blurs once, by the stand-in for blur and frost, while no filter draws the frost', () => {
    const style = layer({
      look: REGULAR,
      blur: 0.6,
      flatBlur: 10.6,
      filterId: null,
    });
    expect(style.backdropFilter).toBe(`blur(10.6px) ${toneCss(REGULAR.tone)}`);
  });

  it('reaches past the glass for the frost, cut to the outline by its mask', () => {
    const pad = frostReach(REGULAR.frost);
    const style = layer({
      look: REGULAR,
      blur: 0.6,
      pad,
      mask: 'url("data:image/svg+xml,outline")',
      maskBox: { left: pad, top: pad, width: 120, height: 44 },
    });
    expect(style).toMatchObject({
      position: 'absolute',
      left: -pad,
      top: -pad,
      right: -pad,
      bottom: -pad,
      backdropFilter: 'blur(0.6px) url(#rnblur-lens-a)',
      maskImage: 'url("data:image/svg+xml,outline")',
      maskSize: '120px 44px',
      maskPosition: `${pad}px ${pad}px`,
      maskRepeat: 'no-repeat',
    });
    // A corner radius on the larger layer would be the wrong outline.
    expect(style.borderRadius).toBeUndefined();
  });

  it('stays inside the glass without a mask for the reach', () => {
    const style = layer({ look: REGULAR, blur: 0.6, pad: 33 });
    expect(style).toMatchObject({ left: 0, top: 0, right: 0, bottom: 0 });
    expect(style.borderRadius).toBe(24);
  });

  it('stays inside the glass while it has no filter for the reach', () => {
    const style = layer({
      look: REGULAR,
      blur: 0.6,
      pad: 33,
      mask: 'url("data:image/svg+xml,outline")',
      maskBox: { left: 33, top: 33, width: 120, height: 44 },
      filterId: null,
    });
    expect(style).toMatchObject({ left: 0, top: 0, right: 0, bottom: 0 });
    expect(style.borderRadius).toBe(24);
    expect(style.maskImage).toBeUndefined();
  });
});
