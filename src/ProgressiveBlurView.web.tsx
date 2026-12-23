import React, { forwardRef, memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ProgressiveBlurViewProps } from './ProgressiveBlurView';
import { materialFor } from './materials';
import { useMaterialScheme } from './useMaterialScheme.web';
import {
  getProgressiveLayers,
  getProgressiveTintGradient,
  progressiveTintScale,
  useBackdropFilterSupport,
  useCornerRadii,
} from './webBlurUtils';
import type { WebBlurStyle } from './webBlurUtils';

export type { ProgressiveBlurViewProps } from './ProgressiveBlurView';

/** Ref to the root view of the web progressive blur view. */
export type ProgressiveBlurViewRef = React.ComponentRef<typeof View>;

/**
 * Web implementation of ProgressiveBlurView.
 *
 * A single CSS `backdrop-filter` cannot vary its radius across an element, so
 * this stacks several absolutely-filled backdrop-filter layers, each masked
 * with a `linear-gradient` band and blurring at half the radius of the one
 * before. Composited, they produce a genuine blur-radius ramp from the
 * `blurAmount` strength at the blurred edge down to sharp at the clear edge,
 * matching the native variable blur rather than fading a constant blur in and
 * out. The `blurType` material tint fades along the same direction on the same
 * curve (t^3, or the smoothstep for `fadeCurve` 'smooth'), and children render above everything, sharp.
 *
 * Without backdrop-filter support (old browsers, server-side rendering) only
 * the tint gradient remains. `downsampleFactor`, `androidFallback` and
 * `reducedTransparencyFallbackColor` are native-only and accepted for API
 * compatibility.
 */
const ProgressiveBlurViewComponent = forwardRef<
  ProgressiveBlurViewRef,
  ProgressiveBlurViewProps
>(
  (
    {
      blurType = 'regular',
      blurAmount = 20,
      direction = 'blurredTopClearBottom',
      startOffset = 0.0,
      fadeCurve = 'easeIn',
      overlayColor,
      style,
      children,
      // Native-only props, accepted for API compatibility
      downsampleFactor: _downsampleFactor,
      androidFallback: _androidFallback,
      reducedTransparencyFallbackColor: _reducedTransparencyFallbackColor,
      ...props
    },
    ref
  ) => {
    const canUseBackdropFilter = useBackdropFilterSupport();
    const radii = useCornerRadii(style);

    const blurLayerStyles = useMemo(() => {
      if (!canUseBackdropFilter) return [];
      return getProgressiveLayers(
        direction,
        startOffset,
        blurAmount,
        fadeCurve
      ).map((layer): WebBlurStyle => {
        const filter = `blur(${layer.radius}px)`;
        return {
          backdropFilter: filter,
          WebkitBackdropFilter: filter,
          maskImage: layer.maskImage,
          WebkitMaskImage: layer.maskImage,
        };
      });
    }, [canUseBackdropFilter, direction, startOffset, blurAmount, fadeCurve]);

    const material = materialFor(blurType, useMaterialScheme());
    const tintLayerStyle = useMemo(
      (): WebBlurStyle => ({
        backgroundImage: getProgressiveTintGradient(
          direction,
          startOffset,
          material.tint,
          progressiveTintScale(blurAmount),
          fadeCurve
        ),
      }),
      [material, direction, startOffset, blurAmount, fadeCurve]
    );

    const overlayLayerStyle = useMemo(
      () => [
        StyleSheet.absoluteFill,
        styles.layer,
        { backgroundColor: overlayColor },
        radii,
      ],
      [overlayColor, radii]
    );

    return (
      <View ref={ref} style={[styles.container, style]} {...props}>
        {blurLayerStyles.map((layerStyle, index) => (
          <View
            key={index}
            style={[StyleSheet.absoluteFill, styles.layer, layerStyle, radii]}
          />
        ))}
        <View
          style={[StyleSheet.absoluteFill, styles.layer, tintLayerStyle, radii]}
        />
        {overlayColor != null && <View style={overlayLayerStyle} />}
        {children}
      </View>
    );
  }
);

ProgressiveBlurViewComponent.displayName = 'ProgressiveBlurView';

export const ProgressiveBlurView: React.NamedExoticComponent<
  ProgressiveBlurViewProps & React.RefAttributes<ProgressiveBlurViewRef>
> = memo(ProgressiveBlurViewComponent);

export default ProgressiveBlurView;

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  layer: {
    pointerEvents: 'none',
  },
});
