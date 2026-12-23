import React, { forwardRef, memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ViewStyle, StyleProp, ColorValue, ViewProps } from 'react-native';
import ReactNativeProgressiveBlurView, {
  type BlurType,
  type ProgressiveBlurDirection,
  type ProgressiveBlurFadeCurve,
} from './ReactNativeProgressiveBlurViewNativeComponent';
import { materialFor } from './materials';
import { useMaterialScheme } from './useMaterialScheme';

export interface ProgressiveBlurViewProps extends ViewProps {
  /**
   * @description The material whose tint the view draws, at full strength
   * where the blur is strongest and fading out with the blur. The tint fades
   * in as `blurAmount` goes from 0 to 10. `regular`, `prominent` and the
   * `system*Material` types without a `Light` or `Dark` suffix follow the
   * color scheme.
   *
   * @default 'regular'
   */
  blurType?: BlurType;

  /**
   * @description The blur radius in points at the most blurred part of the
   * gradient. Android 12 and later and web blur as strongly as iOS at the same
   * value, up to 48. Android 11 and earlier blur less at most amounts.
   *
   * @default 20
   */
  blurAmount?: number;

  /**
   * @description How much QmBlurView scales the captured backdrop down before
   * blurring it (1-16). Lower values keep edges behind the blur from stepping
   * at a higher CPU and memory cost, which grows with the square of the
   * reduction (2 captures 16x the pixels of 8). Applies on Android 11 and
   * earlier. Android 12 and later blur on the GPU and ignore it. Set it once
   * and do not animate it: each new value makes QmBlurView allocate its two
   * capture bitmaps again, about 20 MB at 1 for a full-screen view.
   *
   * @default 8
   *
   * @platform Android
   */
  downsampleFactor?: number;

  /**
   * @description The direction of the progressive blur gradient
   * - 'blurredTopClearBottom': Blur starts at top, clear at bottom
   * - 'blurredBottomClearTop': Blur starts at bottom, clear at top
   * - 'blurredCenterClearTopAndBottom': Blur peaks at center, clear at both edges
   * - 'blurredLeftToClearRight': Blur starts at left, clear at right
   * - 'blurredRightToClearLeft': Blur starts at right, clear at left
   * - 'blurredTopAndBottomClearCenter': Blur at the top and bottom edges, clear in the middle
   *
   * @default 'blurredTopClearBottom'
   */
  direction?: ProgressiveBlurDirection;

  /**
   * @description Plateau size (0.0 to 1.0) reserved before the fade begins,
   * with the same meaning on all platforms. For edge directions it grows the
   * fully-blurred zone from the blurred edge; 0.0 spreads the fade across the
   * whole view. For the center direction the fade always occupies fixed ~20%
   * bands at the clear edges around a blurred center plateau; startOffset
   * insets where those bands start (clamped to 0.3), so 0.0 keeps them at the
   * very edges rather than spreading the fade. For the top and bottom
   * direction it sets the fully-blurred band at each edge (clamped to 0.3),
   * and a ~20% fade toward the clear middle follows it
   *
   * @default 0.0
   */
  startOffset?: number;

  /**
   * @description How the blur strength changes across the fade
   * - 'easeIn': stays light for most of the fade and gets strong close to the fully blurred part
   * - 'smooth': starts and ends gently and is at half strength in the middle, so a short fade still looks soft
   *
   * Android 11 and earlier apply it to the tint only.
   *
   * @default 'easeIn'
   */
  fadeCurve?: ProgressiveBlurFadeCurve;

  /**
   * @description A color to draw instead of the blur and its tint where Android does
   * not blur the view itself: before Android 17 QPR2, inside a `Modal`, under a
   * parent in a hardware layer, or without `ReactNativeBlur_platformBackdrop`.
   * It fades out as the tint does, and is not drawn when `blurAmount` is 0.
   * It saves the work of the library's own blur there. Leave it out to keep
   * that blur.
   *
   * @default undefined
   *
   * @platform Android
   */
  androidFallback?: ColorValue;

  /**
   * @description Color shown in place of the blur when Reduce Transparency is on, not shown when blurAmount is 0
   *
   * @default '#FFFFFF'
   *
   * @platform iOS
   */
  reducedTransparencyFallbackColor?: ColorValue;

  /**
   * @description The overlay color to apply on top of the blur effect
   *
   * @default undefined
   */
  overlayColor?: ColorValue;

  /**
   * @description style object for the progressive blur view
   *
   * @default undefined
   */
  style?: StyleProp<ViewStyle>;

  /**
   * @description Child components to render inside the progressive blur view
   *
   * @default undefined
   */
  children?: React.ReactNode;
}

/** Ref to the underlying native progressive blur view. */
export type ProgressiveBlurViewRef = React.ComponentRef<
  typeof ReactNativeProgressiveBlurView
>;

/**
 * A progressive blur view component that provides variable/gradient blur effects.
 *
 * This component applies a blur effect that gradually changes intensity across the view,
 * creating a smooth gradient from fully blurred to clear (or vice versa).
 *
 * **Platform Support:**
 * - iOS: Full support using private Core Animation filters
 * - Android 12 and later: ramps the blur radius on the GPU, as strong as iOS
 * - Android 11 and earlier: QmBlurView fades one blur out with a gradient mask
 *
 * Children render inside the blur view, above the blur, and the view clips to its corners.
 *
 * A forwarded ref resolves to the underlying native progressive blur view.
 *
 * @example
 * ```tsx
 * // Blur that fades from top (blurred) to bottom (clear)
 * <ProgressiveBlurView
 *   blurType="light"
 *   blurAmount={30}
 *   direction="blurredTopClearBottom"
 *   startOffset={0.2}
 *   style={{ height: 200 }}
 * >
 *   <Text>Content on top of progressive blur</Text>
 * </ProgressiveBlurView>
 * ```
 */
const ProgressiveBlurViewComponent = forwardRef<
  ProgressiveBlurViewRef,
  ProgressiveBlurViewProps
>(
  (
    {
      blurType = 'regular',
      blurAmount = 20,
      downsampleFactor = 8,
      direction = 'blurredTopClearBottom',
      startOffset = 0.0,
      fadeCurve = 'easeIn',
      reducedTransparencyFallbackColor = '#FFFFFF',
      overlayColor,
      style,
      children,
      ...props
    },
    ref
  ) => {
    const overlay = useMemo(
      () => ({ backgroundColor: overlayColor }),
      [overlayColor]
    );
    const material = materialFor(blurType, useMaterialScheme());
    const materialProps = useMemo(
      () => ({
        materialTint: material.tint,
        materialSaturation: material.saturation,
        materialRadius: material.radius,
      }),
      [material]
    );

    // The overlay draws above the blur material and below the children.
    const overlayView =
      overlayColor != null ? (
        <View style={[StyleSheet.absoluteFill, styles.passThrough, overlay]} />
      ) : null;

    // The native view draws its blur first, then the overlay and the children.
    return (
      <ReactNativeProgressiveBlurView
        ref={ref}
        blurType={blurType}
        blurAmount={blurAmount}
        downsampleFactor={downsampleFactor}
        direction={direction}
        startOffset={startOffset}
        fadeCurve={fadeCurve}
        reducedTransparencyFallbackColor={reducedTransparencyFallbackColor}
        {...materialProps}
        style={[styles.clip, style]}
        {...props}
      >
        {overlayView}
        {children}
      </ReactNativeProgressiveBlurView>
    );
  }
);

ProgressiveBlurViewComponent.displayName = 'ProgressiveBlurView';

export const ProgressiveBlurView: React.NamedExoticComponent<
  ProgressiveBlurViewProps & React.RefAttributes<ProgressiveBlurViewRef>
> = memo(ProgressiveBlurViewComponent);

export default ProgressiveBlurView;

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  passThrough: {
    pointerEvents: 'none',
  },
});
