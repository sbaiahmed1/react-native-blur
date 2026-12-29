import React, { forwardRef, memo, useCallback, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LiquidGlassViewProps } from './LiquidGlassView';
import { getFallbackOverlayColor } from './colorUtils';
import { GlassBackdrop } from './GlassBackdrop.web';
import { useGlassGroupPiece } from './glassGroupLayers.web';
import { GLASS_LOOKS } from './glassLook';
import { useGlassRoute } from './glassSupport.web';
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

const isClearTint = (tint: unknown): boolean => {
  if (tint == null) return true;
  if (typeof tint !== 'string') return false;
  const name = tint.trim().toLowerCase();
  return name === '' || name === 'clear' || name === 'transparent';
};

/**
 * Web implementation of LiquidGlassView.
 *
 * Where the browser can run an SVG filter on what is behind an element
 * (Chromium), the glass is a lens: its rim bends the backdrop toward the
 * inside with a thin colour fringe, a rim light follows the outline, and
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

    const look = GLASS_LOOKS[glassType === 'regular' ? 'regular' : 'clear'];
    const shape = useGlassShape(hostRef, lens, radiiKey);
    const filterId = useLensFilter(lens ? shape : null, look);
    const pressed = useGlassPress(hostRef, lens && isInteractive);
    // Inside a LiquidGlassContainer, glass that merges with its neighbours is
    // drawn once for the whole shape, by `group.layers`.
    const group = useGlassGroupPiece(
      hostRef,
      shape,
      look,
      glassTintColor,
      glassOpacity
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
      if (merged || isClearTint(glassTintColor)) return null;
      const opacity =
        Math.min(Math.max(glassOpacity, 0), 1) * look.tintStrength;
      if (!(opacity > 0)) return null;
      return [
        StyleSheet.absoluteFill,
        styles.layer,
        { backgroundColor: glassTintColor, opacity },
        radii,
      ];
    }, [lens, merged, look, glassTintColor, glassOpacity, radii]);

    const rimStyle = useMemo(() => {
      if (!lens) return null;
      const light: GlassStyle = {
        boxShadow: merged ? undefined : look.rim,
        backgroundImage: pressed ? look.pressLight : undefined,
      };
      return [StyleSheet.absoluteFill, styles.layer, light, radii];
    }, [lens, merged, look, pressed, radii]);

    const hostStyle = useMemo((): GlassStyle | null => {
      if (!lens) return null;
      return {
        boxShadow: merged ? undefined : look.shadow,
        // The CSS `scale` property, so a `transform` in `style` still applies.
        scale: pressed ? String(look.pressScale) : undefined,
        transitionProperty: isInteractive ? 'scale' : undefined,
        transitionDuration: isInteractive ? '160ms' : undefined,
        transitionTimingFunction: isInteractive
          ? 'cubic-bezier(0.2, 0.8, 0.2, 1)'
          : undefined,
      };
    }, [lens, merged, look, pressed, isInteractive]);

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
            scheme={scheme}
            filterId={filterId}
            radii={radii}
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
