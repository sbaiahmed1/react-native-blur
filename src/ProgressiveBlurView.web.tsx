import React, { forwardRef, memo, useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import type { ProgressiveBlurViewProps } from './ProgressiveBlurView';
import { materialFor } from './materials';
import { isHorizontalDirection } from './progressiveStack';
import { useMaterialScheme } from './useMaterialScheme.web';
import {
  useDevicePixelRatio,
  getProgressiveLayers,
  getProgressiveTintGradient,
  progressiveEngine,
  progressiveTintScale,
  useBackdropFilterSupport,
  useCornerRadii,
} from './webBlurUtils';
import type { WebBlurStyle } from './webBlurUtils';

export type { ProgressiveBlurViewProps } from './ProgressiveBlurView';

/** The step in px by which the view follows its own size: far less than a change of size changes its layers. */
const SIZE_STEP = 8;

const NO_SIZE = { width: 0, height: 0 };

/** Ref to the root view of the web progressive blur view. */
export type ProgressiveBlurViewRef = React.ComponentRef<typeof View>;

/**
 * Web implementation of ProgressiveBlurView.
 *
 * A single CSS `backdrop-filter` cannot vary its radius across an element, so
 * this stacks absolutely-filled backdrop-filter layers, weakest first. Each
 * blurs what the layers under it drew and is masked with a `linear-gradient`,
 * so the stack draws a blur-radius ramp from the `blurAmount` strength at the
 * blurred edge down to sharp at the clear edge: the sigma iOS draws at each
 * point, not a constant blur fading in and out. A layer also blurs along the
 * fade, so the stack is worked out again for the laid out length of the view,
 * and for the browser engine. The `blurType` material tint fades along the
 * same direction on the same curve (t^3, or the smoothstep for `fadeCurve`
 * 'smooth'), and children render above everything, sharp.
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
      onLayout,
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

    // The size of the view in px, 0 until it is laid out. It moves in steps of
    // SIZE_STEP, so a view that is being resized works its layers out again
    // every few px and not on every frame.
    const [size, setSize] = useState(NO_SIZE);
    const handleLayout = useCallback(
      (event: LayoutChangeEvent) => {
        const { layout } = event.nativeEvent;
        const width = Math.round(layout.width / SIZE_STEP) * SIZE_STEP;
        const height = Math.round(layout.height / SIZE_STEP) * SIZE_STEP;
        setSize((before) =>
          before.width === width && before.height === height
            ? before
            : { width, height }
        );
        onLayout?.(event);
      },
      [onLayout]
    );
    // The fade runs along the width for the left and right directions.
    const length = isHorizontalDirection(direction) ? size.width : size.height;

    // The layers are fitted to the device px, which a zoom changes.
    const pixelRatio = useDevicePixelRatio();
    const blurLayerStyles = useMemo(() => {
      if (!canUseBackdropFilter) return [];
      return getProgressiveLayers(
        direction,
        startOffset,
        blurAmount,
        fadeCurve,
        {
          length,
          engine: progressiveEngine(),
          devicePixelRatio: pixelRatio,
        }
      ).map((layer): WebBlurStyle => ({
        backdropFilter: layer.filter,
        WebkitBackdropFilter: layer.filter,
        maskImage: layer.maskImage,
        WebkitMaskImage: layer.maskImage,
      }));
    }, [
      canUseBackdropFilter,
      direction,
      startOffset,
      blurAmount,
      fadeCurve,
      length,
      pixelRatio,
    ]);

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
      <View
        ref={ref}
        style={[styles.container, style]}
        onLayout={handleLayout}
        {...props}
      >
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
