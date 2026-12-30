import React, { forwardRef, memo, useCallback, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import type { LiquidGlassViewProps } from './LiquidGlassView';
import { getFallbackOverlayColor } from './colorUtils';
import { GlassBackdrop } from './GlassBackdrop.web';
import { useGlassGroupPiece } from './glassGroupLayers.web';
import { outlinePath } from './glassLens';
import { GLASS_LOOKS, shadowFor } from './glassLook';
import { blurFor, frostReach, standInBlur } from './glassTone';
import { useGlassRoute } from './glassSupport.web';
import { cssOnlyTint, readTint } from './glassTint.web';
import { useGlassPress, useGlassShape, useLensFilter } from './glassView.web';
import { useMaterialScheme } from './useMaterialScheme.web';
import { useCornerRadii } from './webBlurUtils';
import type { WebBlurStyle } from './webBlurUtils';

export type { LiquidGlassViewProps } from './LiquidGlassView';

/** Ref to the root view of the web liquid glass view. */
export type LiquidGlassViewRef = React.ComponentRef<typeof View>;

/** The web-only CSS the glass layers use, on top of what the blur views use. */
type GlassStyle = WebBlurStyle & {
  scale?: string;
  transitionProperty?: string;
  transitionDuration?: string;
  transitionTimingFunction?: string;
};

/**
 * Web implementation of LiquidGlassView.
 *
 * Where the browser can run an SVG filter on what is behind the glass, the
 * glass is a lens fitted to UIGlassEffect on iOS: its rim bends the backdrop
 * toward the inside, a rim light runs along its top and bottom edges, and
 * `glassType`, `glassTintColor`, `glassOpacity` and `isInteractive` all apply.
 * Everywhere else, and during server-side rendering, it draws the same strong
 * blur with a light tint as before.
 *
 * `ignoreSafeArea`, `androidFallback` and `reducedTransparencyFallbackColor`
 * are native-only and accepted for API compatibility.
 */
const LiquidGlassViewComponent = forwardRef<
  LiquidGlassViewRef,
  LiquidGlassViewProps
>(
  (
    {
      glassType = 'clear',
      glassTintColor = 'transparent',
      glassOpacity = 1.0,
      isInteractive = true,
      style,
      children,
      // Native-only props, accepted for API compatibility
      androidFallback: _androidFallback,
      reducedTransparencyFallbackColor: _reducedTransparencyFallbackColor,
      ignoreSafeArea: _ignoreSafeArea,
      ...props
    },
    forwardedRef
  ) => {
    const route = useGlassRoute();
    const lens = route !== 'none';
    const scheme = useMaterialScheme();
    const radii = useCornerRadii(style);
    const radiiKey = JSON.stringify(radii);

    const hostRef = useRef<LiquidGlassViewRef | null>(null);
    const setRef = useCallback(
      (value: LiquidGlassViewRef | null) => {
        hostRef.current = value;
        if (typeof forwardedRef === 'function') forwardedRef(value);
        else if (forwardedRef) forwardedRef.current = value;
      },
      [forwardedRef]
    );

    const look =
      GLASS_LOOKS[glassType === 'regular' ? 'regular' : 'clear'][scheme];
    // The shape is measured again when the style turns the view or stops to.
    const turnKey = JSON.stringify(
      (StyleSheet.flatten(style) as ViewStyle | undefined)?.transform ?? null
    );
    const shape = useGlassShape(hostRef, lens, `${radiiKey}${turnKey}`);
    // A view with an elliptical corner is drawn flat, by itself, and so is a
    // view that is turned.
    const round = shape && !shape.elliptical ? shape : null;
    const bent = round && !round.turned ? round : null;
    // The layers fill the box inside the view's border, where a corner is
    // smaller than the view's own by the border. They take the corners that
    // were measured there, which are the ones the lens is made for. Until the
    // view is measured, and for elliptical corners, they take the view's own.
    const innerRadii = useMemo(
      (): ViewStyle =>
        round
          ? {
              borderTopLeftRadius: round.radii[0],
              borderTopRightRadius: round.radii[1],
              borderBottomRightRadius: round.radii[2],
              borderBottomLeftRadius: round.radii[3],
            }
          : radii,
      [round, radii]
    );
    // The tint is part of the lens filter: how dark it reads depends on what
    // is under it, which a layer of one colour cannot follow.
    const tintRule = look.tint;
    const tint = useMemo(
      () => (lens ? readTint(glassTintColor, glassOpacity, tintRule) : null),
      [lens, glassTintColor, glassOpacity, tintRule]
    );
    const cssTint = useMemo(
      () => (lens && !tint ? cssOnlyTint(glassTintColor) : null),
      [lens, tint, glassTintColor]
    );
    // The lens filter also draws the frost, on a layer that reaches past the
    // glass for it: over the real backdrop and over a copy of it alike.
    const frosted = lens;
    const pad = frosted ? frostReach(look.frost) : 0;
    const filterId = useLensFilter(
      lens ? bent : null,
      look,
      tint ? tint.affine : null,
      pad,
      frosted
    );
    const side = shape ? Math.min(shape.width, shape.height) : 0;
    const blur = blurFor(look.blur, side);
    // The larger layer of frosted glass is cut to the outline by a mask.
    const outline = useMemo(() => {
      if (!shape || !(pad > 0)) return null;
      const { width, height } = shape;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><path d="${outlinePath(shape)}"/></svg>`;
      return {
        mask: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
        box: { left: pad, top: pad, width, height },
      };
    }, [shape, pad]);
    const pressed = useGlassPress(hostRef, lens && isInteractive);
    // Inside a LiquidGlassContainer, glass that merges with its neighbours is
    // drawn once for the whole shape, by `group.layers`.
    // A tint only CSS can read is drawn by the view itself, as a flat layer.
    // A merged shape draws its tints from numbers, so such a view stays out.
    const group = useGlassGroupPiece(
      hostRef,
      cssTint ? null : bent,
      look,
      tint
    );
    const merged = group.merged;

    const tintStyle = useMemo(() => {
      if (!lens) {
        const overlay = getFallbackOverlayColor(glassTintColor, glassOpacity);
        if (overlay == null) return null;
        return [
          StyleSheet.absoluteFill,
          styles.layer,
          { backgroundColor: overlay },
          radii,
        ];
      }
      if (!tint) {
        // A colour only CSS can read, such as `var(--brand)`, cannot go into
        // the lens filter. It is a flat layer over the glass.
        if (!cssTint) return null;
        return [
          StyleSheet.absoluteFill,
          styles.layer,
          {
            backgroundColor: cssTint,
            opacity: Math.min(Math.max(glassOpacity, 0), 1),
          },
          innerRadii,
        ];
      }
      // Until the lens filter is in the page the tint is a flat layer.
      if (merged || filterId) return null;
      return [
        StyleSheet.absoluteFill,
        styles.layer,
        {
          backgroundColor: `rgb(${tint.flat.slice(0, 3).join(', ')})`,
          opacity: tint.strength,
        },
        innerRadii,
      ];
    }, [
      lens,
      merged,
      filterId,
      tint,
      cssTint,
      glassTintColor,
      glassOpacity,
      radii,
      innerRadii,
    ]);

    const rimStyle = useMemo(() => {
      if (!lens) return null;
      const light: GlassStyle = {
        boxShadow: merged ? undefined : look.rim,
        backgroundImage: pressed ? look.pressLight : undefined,
      };
      return [StyleSheet.absoluteFill, styles.layer, light, innerRadii];
    }, [lens, merged, look, pressed, innerRadii]);

    const hostStyle = useMemo((): GlassStyle | null => {
      if (!lens) return null;
      return {
        boxShadow: merged ? undefined : shadowFor(look, side),
        // The CSS `scale` property, so a `transform` in `style` still applies.
        scale: pressed ? String(look.pressScale) : undefined,
        transitionProperty: isInteractive ? 'scale' : undefined,
        transitionDuration: isInteractive ? '160ms' : undefined,
        transitionTimingFunction: isInteractive
          ? 'cubic-bezier(0.2, 0.8, 0.2, 1)'
          : undefined,
      };
    }, [lens, merged, look, side, pressed, isInteractive]);

    const glass = (
      <View
        ref={setRef}
        style={[styles.container, hostStyle, style]}
        {...props}
      >
        {/* The backdrop behind the content, then the tint and the rim light,
            and children on top: sibling paint order handles the stacking. The
            three layers keep their places so children never remount when the
            lens takes over from the fallback. */}
        {merged ? null : (
          <GlassBackdrop
            route={route}
            look={look}
            blur={blur}
            flatBlur={standInBlur(blur, look.frost)}
            pad={pad}
            mask={outline?.mask}
            maskBox={outline?.box}
            scheme={scheme}
            filterId={filterId}
            tint={tint}
            radii={innerRadii}
          />
        )}
        {tintStyle ? <View style={tintStyle} /> : null}
        {rimStyle ? <View style={rimStyle} /> : null}
        {children}
      </View>
    );
    // The layers of a merged shape go just under the view, outside it, so
    // its own clipping does not cut them.
    return (
      <>
        {group.layers}
        {glass}
      </>
    );
  }
);

LiquidGlassViewComponent.displayName = 'LiquidGlassView';

export const LiquidGlassView: React.NamedExoticComponent<
  LiquidGlassViewProps & React.RefAttributes<LiquidGlassViewRef>
> = memo(LiquidGlassViewComponent);

export default LiquidGlassView;

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  layer: {
    pointerEvents: 'none',
  },
});
