import React, {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import { FALLBACK_BLUR_AMOUNT } from './colorUtils';
import { mirrorBlur, mirrorShrink, mountMirror } from './glassMirror.web';
import type { MirrorHandle, MirrorState } from './glassMirror.web';
import {
  MIRROR_SOLID_FILTER,
  acquireScaledFilter,
} from './glassMirrorFilter.web';
import type { ScaledFilter } from './glassMirrorFilter.web';
import type { GlassRoute } from './glassSupport.web';
import type { GlassLook } from './glassLook';
import type { GlassTint } from './glassTint.web';
import { flatTint, toneColor, toneCss } from './glassTone';
import { materialFor } from './materials';
import type { MaterialScheme } from './materials';
import { blurLayerStyle, useBackdropFilterSupport } from './webBlurUtils';
import type { WebBlurStyle } from './webBlurUtils';

export interface GlassBackdropProps {
  /** How this browser draws glass. */
  route: GlassRoute;
  look: GlassLook;
  /** The blur of this piece of glass, a Gaussian sigma in px (`blurFor`). */
  blur: number;
  /**
   * The one blur that stands in for `blur` and the frost together, until the
   * lens filter, which draws the frost, is in the page (`standInBlur`).
   */
  flatBlur: number;
  /**
   * How far in px the layer reaches past the glass on every side, so that
   * the frost takes in what lies around the glass. The
   * lens filter is made for the same reach, and `mask` with `maskBox` cuts
   * the layer to the outline. A corner radius cannot: on a larger layer it
   * is the wrong outline, and an ancestor that clips to it loses its corners
   * in Chromium once another rounded ancestor clips as well.
   */
  pad?: number;
  scheme: MaterialScheme;
  /** The id of the lens filter in the page, or null while there is none. */
  filterId: string | null;
  /**
   * The tint that `filterId` draws. On the `mirror` route the filter runs
   * over the copy, so while the copy is not shown, and for a backdrop too
   * large to copy, the layer draws the tint flat over what stands in.
   */
  tint?: GlassTint | null;
  /** The corner radii of the glass, so the layer clips to the same outline. */
  radii: ViewStyle;
  /**
   * An image whose alpha is the outline of the glass, as a CSS `url()`, for
   * glass that is not a rounded rectangle.
   */
  mask?: string;
  /**
   * Where the mask image sits in the layer, in px from its top left corner.
   * Without it the image is stretched over the layer.
   */
  maskBox?: GlassMaskBox;
  /**
   * How far in px the layer its caller made already reaches past the glass
   * on every side, as the layer of a merged shape does. On the `mirror`
   * route that room does not count toward the largest glass a copy is made
   * for. A layer that reaches out by `pad` says so by itself.
   */
  room?: number;
  /**
   * How see-through the layer is, from 0 to 1, for glass drawn next to a
   * view that fades and not inside it. It is set on the layer that shows the
   * backdrop: an element above it with an opacity would cut the layer off
   * from the backdrop it reads.
   */
  opacity?: number;
}

/** A box inside the backdrop layer, in px. */
export interface GlassMaskBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The web-only CSS that fits a mask image to its layer. */
type MaskStyle = WebBlurStyle & {
  maskSize?: string;
  WebkitMaskSize?: string;
  maskPosition?: string;
  WebkitMaskPosition?: string;
  maskRepeat?: string;
  WebkitMaskRepeat?: string;
};

const maskStyle = (mask: string, box: GlassMaskBox | undefined): MaskStyle => {
  const size = box ? `${box.width}px ${box.height}px` : '100% 100%';
  const position = box ? `${box.left}px ${box.top}px` : '0 0';
  return {
    maskImage: mask,
    WebkitMaskImage: mask,
    maskSize: size,
    WebkitMaskSize: size,
    maskPosition: position,
    WebkitMaskPosition: position,
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
  };
};

type LayerProps = Omit<GlassBackdropProps, 'route'>;

// Effects that must be done before the browser paints, so that a mirror
// shows its copy in the first frame of its glass. On a server nothing
// paints, and React asks not to be given a layout effect there.
const useBeforePaint =
  typeof (globalThis as { document?: unknown }).document === 'undefined'
    ? useEffect
    : useLayoutEffect;

/** The web-only CSS of the mirror's layers. */
type MirrorStyle = WebBlurStyle & {
  visibility?: string;
  transition?: string;
  willChange?: string;
};

/** The inline style of an element in the page. */
interface CSSStyle {
  setProperty(name: string, value: string): void;
}

/** How long the copy takes to come back after a scroll, in ms. */
const RETURN_MS = 160;

const styleOfNode = (node: unknown): CSSStyle | undefined =>
  (node as { style?: CSSStyle } | null)?.style;

/** The colour of a tint over glass on a page of `scheme`, for a layer that cannot follow the glass. */
export function pageTint(
  tint: GlassTint,
  look: GlassLook,
  scheme: MaterialScheme
): number[] {
  const page = scheme === 'dark' ? 0.1 : 0.9;
  const [glass] = toneColor(look.tone, [page, page, page]);
  return flatTint(tint.rgb, look.tint, Math.min(Math.max(glass, 0), 1)).map(
    (channel) => Math.round(channel * 255)
  );
}

/** Hides the copy and blurs the page in its place, with the styles the next render gives them. */
function showPage(anchor: unknown, copy: unknown, blur: string): void {
  const under = styleOfNode(anchor);
  under?.setProperty('-webkit-backdrop-filter', blur);
  under?.setProperty('backdrop-filter', blur);
  const over = styleOfNode(copy);
  over?.setProperty('transition', 'none');
  over?.setProperty('opacity', '0');
}

const FADE_IN = `opacity ${RETURN_MS}ms ease-out`;

/** Fades the copy back in, with the styles the next render gives it. */
function showCopy(copy: unknown): void {
  const over = styleOfNode(copy);
  over?.setProperty('transition', FADE_IN);
  over?.setProperty('opacity', '1');
}

/**
 * The lens filter for a copy drawn `shrink` times smaller than the glass:
 * a version of `filterId` with its distances divided, once Safari can draw it.
 */
function useScaledFilter(
  filterId: string | null,
  shrink: number,
  soften: number
): string | null {
  const [scaled, setScaled] = useState<ScaledFilter | null>(null);
  // Every filter this layer has asked for and not released, oldest first.
  const held = useRef<ScaledFilter[]>([]);
  const mounted = useRef(true);
  const wanted = useRef<string | null>(null);
  useBeforePaint(() => {
    wanted.current = filterId;
    if (!filterId) {
      setScaled(null);
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const take = (): boolean => {
      const filter = acquireScaledFilter(filterId, shrink, soften);
      if (!filter) return false;
      held.current.push(filter);
      if (!filter.isNew) {
        setScaled(filter);
        return true;
      }
      // The last filter stays until this one can be drawn. Every new one gets its turn, in order.
      requestAnimationFrame(() => {
        if (!mounted.current || !wanted.current) return;
        setScaled((shown) =>
          held.current.indexOf(filter) >
          (shown ? held.current.indexOf(shown) : -1)
            ? filter
            : shown
        );
      });
      return true;
    };
    // The filter may be put in the page by an effect that runs after this
    // one, such as a parent's. Look again on the next frames.
    let tries = 20;
    const retry = () => {
      if (!take() && --tries > 0) timer = setTimeout(retry, 50);
    };
    if (!take()) timer = setTimeout(retry, 0);
    return () => clearTimeout(timer);
  }, [filterId, shrink, soften]);
  useEffect(() => {
    // The layer has rendered with `scaled`: the filters before it can go.
    const all = held.current;
    const first = scaled
      ? all.indexOf(scaled)
      : wanted.current
        ? 0
        : all.length;
    for (const filter of all.splice(0, Math.max(first, 0))) filter.release();
  }, [scaled]);
  useEffect(() => {
    mounted.current = true;
    const filters = held.current;
    return () => {
      mounted.current = false;
      for (const filter of filters.splice(0)) filter.release();
    };
  }, []);
  return scaled ? scaled.id : null;
}

/**
 * The bottom layer on the `mirror` route: a live copy of what is behind the
 * glass, with the lens filter run over the copy. The filter is the one the
 * `backdrop` route uses, so the glass is drawn to the same model with the
 * same numbers: the blurred backdrop bent by the lens, the frost mixed in,
 * then the glass's colour. Frosted glass gets a layer that reaches past the
 * glass, as on the `backdrop` route, so its frost takes in what lies around
 * it as far as the copy holds that. While the copy is not there the layer
 * blurs the real backdrop without bending it, and for a backdrop too large to
 * copy it draws the strong blur of the `none` route.
 */
const MirrorBackdrop = memo(function MirrorBackdrop({
  look,
  blur,
  flatBlur,
  pad = 0,
  scheme,
  filterId,
  tint,
  radii,
  mask,
  maskBox,
  room = 0,
  opacity = 1,
}: LayerProps) {
  const anchorRef = useRef<React.ComponentRef<typeof View>>(null);
  const hostRef = useRef<React.ComponentRef<typeof View>>(null);
  const scaleRef = useRef<React.ComponentRef<typeof View>>(null);
  const mirrorRef = useRef<MirrorHandle | null>(null);
  const [state, setState] = useState<MirrorState>('pending');
  // Whether the copy comes back after a scroll, over the blur it takes over from.
  const [returns, setReturns] = useState(false);
  const fadeRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Glass with a frost has it drawn by the lens filter, which then wants its
  // picture blurred first. Glass without one is bent and then blurred.
  const frosted = look.frost.share > 0 && look.frost.sigma > 0;
  const shrink = mirrorShrink(blur, frosted);
  const lensId = useScaledFilter(filterId, shrink, frosted ? blur : 0);
  const hasBackdropFilter = useBackdropFilterSupport();
  // A layer that reaches past the glass has no corners of its own.
  const reach = filterId && mask && pad > 0 ? pad : 0;
  // What of the layer is not glass, whoever made the layer larger.
  const spare = reach || Math.max(room, 0);

  const flat = `blur(${flatBlur}px) ${toneCss(look.tone)}`;
  const tintRef = useRef<React.ComponentRef<typeof View>>(null);
  const pageRef = useRef({ blur: flat, tint: 0 });
  useBeforePaint(() => {
    pageRef.current = { blur: flat, tint: tint?.strength ?? 0 };
  }, [flat, tint]);

  useBeforePaint(() => {
    const anchor = anchorRef.current;
    const host = hostRef.current;
    if (!anchor || !host) return undefined;
    const mirror = mountMirror(anchor, host, (next) => {
      // A render can come some frames later, and the old copy would trail the scroll until then.
      if (next === 'paused') {
        const under = pageRef.current;
        showPage(anchor, scaleRef.current, under.blur);
        styleOfNode(tintRef.current)?.setProperty('opacity', `${under.tint}`);
      } else if (next === 'live') showCopy(scaleRef.current);
      clearTimeout(fadeRef.current);
      if (next === 'live') {
        // What is under the copy would show through a page that is not solid.
        fadeRef.current = setTimeout(() => setReturns(false), 2 * RETURN_MS);
      }
      if (next === 'paused') setReturns(true);
      else if (next !== 'live') setReturns(false);
      setState(next);
    });
    mirrorRef.current = mirror;
    mirror?.setRoom(spare);
    // Copied before the first paint: glass that takes over from a merged
    // shape, or that has just come to the page, shows no unbent frame.
    mirror?.prime();
    return () => {
      mirrorRef.current = null;
      mirror?.destroy();
      clearTimeout(fadeRef.current);
      setState('pending');
    };
  }, []);
  useBeforePaint(() => {
    mirrorRef.current?.setShrink(shrink);
  }, [shrink]);
  useBeforePaint(() => {
    mirrorRef.current?.setRoom(spare);
  }, [spare]);
  // Until its lens is there the copy would show without the tint, so the page is blurred in its place.
  const live = state === 'live' && (!filterId || lensId !== null);

  const anchorStyle = useMemo(() => {
    let layer: MirrorStyle = {};
    if (state === 'failed') {
      layer = blurLayerStyle(
        materialFor('regular', scheme),
        FALLBACK_BLUR_AMOUNT,
        hasBackdropFilter
      );
    } else if (!live || returns) {
      layer = { backdropFilter: flat, WebkitBackdropFilter: flat };
    }
    return [
      StyleSheet.absoluteFill,
      styles.layer,
      styles.clip,
      layer,
      reach
        ? { left: -reach, top: -reach, right: -reach, bottom: -reach }
        : radii,
      // The mask of a single piece of glass is for its larger layer only.
      mask && (reach || pad === 0) ? maskStyle(mask, maskBox) : null,
      opacity < 1 ? { opacity } : null,
    ];
  }, [
    flat,
    scheme,
    state,
    live,
    returns,
    hasBackdropFilter,
    radii,
    reach,
    pad,
    mask,
    maskBox,
    opacity,
  ]);

  // The copy is drawn `shrink` times smaller and scaled back up here.
  const scaleStyle = useMemo(() => {
    const fade: MirrorStyle | null = returns
      ? {
          opacity: live ? 1 : 0,
          // It leaves at once: a copy that fades out would trail the scroll.
          transition: live ? FADE_IN : 'none',
        }
      : null;
    // Without a layer of its own WebKit can leave the filter out.
    const own: MirrorStyle = { willChange: 'transform' };
    if (shrink === 1) return [StyleSheet.absoluteFill, own, fade];
    const layer: MirrorStyle = {
      ...own,
      position: 'absolute',
      left: 0,
      top: 0,
      width: `${100 / shrink}%`,
      height: `${100 / shrink}%`,
      transform: [{ scale: shrink }],
      transformOrigin: 'left top',
    };
    return [layer, fade];
  }, [shrink, live, returns]);

  const hostStyle = useMemo(() => {
    let filter: string;
    if (!lensId) {
      // No lens yet: the copy is flat, with one blur for its blur and its
      // frost and with its colour from CSS.
      const sigma = Number(mirrorBlur(flatBlur, shrink).toFixed(3));
      filter = `${sigma > 0 ? `blur(${sigma}px) ` : ''}${toneCss(look.tone)}`;
    } else if (frosted) {
      // The filter blurs, bends, frosts and colours the copy by itself.
      filter = `url(#${lensId})`;
    } else {
      // The blur fades the edge of the copy, and the next filter makes it
      // solid again. The parent's outline then clips what the two grew past
      // it. The `url()` comes first: Safari draws an SVG filter that follows
      // a leading blur a few pixels off.
      const sigma = Number(mirrorBlur(blur, shrink).toFixed(3));
      const soft =
        sigma > 0 ? ` blur(${sigma}px) url(#${MIRROR_SOLID_FILTER})` : '';
      filter = `url(#${lensId})${soft}`;
    }
    const layer: MirrorStyle = {
      filter,
      visibility: live ? 'visible' : 'hidden',
    };
    return [StyleSheet.absoluteFill, styles.clip, layer];
  }, [look, blur, flatBlur, frosted, lensId, shrink, live]);

  // The lens filter carries the tint, and the filter is on the copy. Without
  // the copy the glass would lose its tint: draw it flat, as the view does
  // before the filter is in the page.
  const tintStyle = useMemo(() => {
    if (!filterId || !tint || !(tint.strength > 0)) return null;
    const colour = pageTint(tint, look, scheme);
    return [
      StyleSheet.absoluteFill,
      {
        backgroundColor: `rgb(${colour.join(', ')})`,
        opacity: live && !returns ? 0 : tint.strength,
      },
    ];
  }, [live, returns, filterId, tint, look, scheme]);

  return (
    <View ref={anchorRef} style={anchorStyle}>
      {tintStyle ? <View ref={tintRef} style={tintStyle} /> : null}
      <View ref={scaleRef} style={scaleStyle}>
        <View ref={hostRef} style={hostStyle} />
      </View>
    </View>
  );
});

/**
 * The bottom layer of a piece of glass: what is behind it, as the glass shows
 * it. Each route draws it its own way, and every other layer of the glass
 * (tint, rim light, children) is the same on all of them.
 *
 * - `backdrop`: a blur and then the lens filter run as one `backdrop-filter`.
 *   The filter bends the blurred backdrop and gives it the glass's colour.
 * - `mirror`: the same filter runs as a `filter` over a live copy of what is
 *   behind the glass, kept inside this layer, with the blur inside it.
 * - `none`: the fallback, a strong "regular" blur as on Android and older iOS.
 */
export const GlassBackdrop = memo(function GlassBackdrop({
  route,
  look,
  blur,
  flatBlur,
  pad = 0,
  scheme,
  filterId,
  tint,
  radii,
  mask,
  maskBox,
  room,
  opacity = 1,
}: GlassBackdropProps) {
  const hasBackdropFilter = useBackdropFilterSupport();
  // A layer that reaches past the glass has no corners of its own.
  const reach = route === 'backdrop' && filterId && mask && pad > 0 ? pad : 0;
  const style = useMemo(() => {
    let layer: WebBlurStyle;
    if (route === 'backdrop') {
      // The blur comes first, as on iOS: the rim shows the blurred backdrop
      // bent, and Chromium blurs it evenly up to the outline. A blur after
      // the lens would thin out there. Before the filter is in the page the
      // glass is flat, never unblurred, with its colour from CSS.
      const filter = filterId
        ? `blur(${blur}px) url(#${filterId})`
        : `blur(${flatBlur}px) ${toneCss(look.tone)}`;
      layer = { backdropFilter: filter, WebkitBackdropFilter: filter };
    } else {
      layer = blurLayerStyle(
        materialFor('regular', scheme),
        FALLBACK_BLUR_AMOUNT,
        hasBackdropFilter
      );
    }
    return [
      StyleSheet.absoluteFill,
      styles.layer,
      layer,
      reach
        ? { left: -reach, top: -reach, right: -reach, bottom: -reach }
        : radii,
      // The mask of a single piece of glass is for its larger layer only.
      mask && (reach || pad === 0) ? maskStyle(mask, maskBox) : null,
      opacity < 1 ? { opacity } : null,
    ];
  }, [
    reach,
    pad,
    route,
    look,
    blur,
    flatBlur,
    scheme,
    filterId,
    hasBackdropFilter,
    radii,
    mask,
    maskBox,
    opacity,
  ]);
  if (route === 'mirror') {
    return (
      <MirrorBackdrop
        look={look}
        blur={blur}
        flatBlur={flatBlur}
        pad={pad}
        scheme={scheme}
        filterId={filterId}
        tint={tint}
        radii={radii}
        mask={mask}
        maskBox={maskBox}
        room={room}
        opacity={opacity}
      />
    );
  }
  return <View style={style} />;
});

const styles = StyleSheet.create({
  layer: {
    pointerEvents: 'none',
  },
  clip: {
    overflow: 'hidden',
  },
});
