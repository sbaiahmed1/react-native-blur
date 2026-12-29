import React, { forwardRef, memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ViewStyle, StyleProp, ColorValue, ViewProps } from 'react-native';
import ReactNativeBlurView, {
  type BlurType,
  type NativeProps,
} from './ReactNativeBlurViewNativeComponent';
import { materialFor } from './materials';
import { useMaterialScheme } from './useMaterialScheme';

export interface BlurViewProps extends ViewProps {
  /**
   * @description The material to draw: the blur, saturation and tint of the
   * iOS blur style of the same name. `regular`, `prominent` and the
   * `system*Material` types without a `Light` or `Dark` suffix follow the
   * color scheme.
   *
   * @default 'xlight'
   */
  blurType?: BlurType;

  /**
   * @description How much of the `blurType` material to draw, from 0 for
   * none to 100 for the whole material.
   *
   * @default 10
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
   * @description A color to draw instead of the blur and its tint where Android does
   * not blur the view itself: before Android 17 QPR2, inside a `Modal`, in
   * a software layer, or without `ReactNativeBlur_platformBackdrop`. Not drawn
   * when `blurAmount` is 0.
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
   * @description style object for the blur view
   *
   * @default undefined
   */
  style?: StyleProp<ViewStyle>;

  /**
   * @description Whether the blur view should ignore safe area insets
   *
   * @default true
   *
   * @platform iOS
   */
  ignoreSafeArea?: boolean;

  /**
   * @description Child components to render inside the blur view
   *
   * @default undefined
   */
  children?: React.ReactNode;
}

/** Ref to the underlying native blur view. */
export type BlurViewRef = React.ComponentRef<typeof ReactNativeBlurView>;

/**
 * A cross-platform blur view component that provides native blur effects.
 *
 * On iOS, this uses UIVisualEffectView for true blur effects.
 * On Android 12 and later, it blurs the views drawn behind it on the GPU. Android 11 and earlier use QmBlurView.
 *
 * Children render inside the blur view, above the blur, and the view clips to its corners.
 *
 * A forwarded ref resolves to the underlying native blur view.
 *
 * @example
 * ```tsx
 * <BlurView
 *   blurType="light"
 *   blurAmount={20}
 *   style={{ flex: 1 }}
 * >
 *   <Text>Content on top of blur</Text>
 *   <Button title="Interactive Button" onPress={() => {}} />
 * </BlurView>
 * ```
 */
const BlurViewComponent = forwardRef<BlurViewRef, BlurViewProps>(
  (
    {
      blurType = 'xlight',
      blurAmount = 10,
      downsampleFactor = 8,
      reducedTransparencyFallbackColor = '#FFFFFF',
      overlayColor,
      style,
      children,
      ignoreSafeArea = true,
      ...props
    },
    ref
  ) => {
    const overlay = useMemo(
      () => ({ backgroundColor: overlayColor }),
      [overlayColor]
    );
    const material = materialFor(blurType, useMaterialScheme());
    const commonProps = useMemo<NativeProps>(
      () => ({
        blurType,
        blurAmount,
        downsampleFactor,
        ignoreSafeArea,
        reducedTransparencyFallbackColor,
        materialTint: material.tint,
        materialSaturation: material.saturation,
        materialRadius: material.radius,
      }),
      [
        blurType,
        blurAmount,
        downsampleFactor,
        ignoreSafeArea,
        reducedTransparencyFallbackColor,
        material,
      ]
    );

    // The overlay draws above the blur material and below the children.
    const overlayView =
      overlayColor != null ? (
        <View style={[StyleSheet.absoluteFill, styles.passThrough, overlay]} />
      ) : null;

    // The native view draws its blur first, then the overlay and the children.
    return (
      <ReactNativeBlurView
        ref={ref}
        style={[styles.clip, style]}
        {...commonProps}
        {...props}
      >
        {overlayView}
        {children}
      </ReactNativeBlurView>
    );
  }
);

BlurViewComponent.displayName = 'BlurView';

export const BlurView: React.NamedExoticComponent<
  BlurViewProps & React.RefAttributes<BlurViewRef>
> = memo(BlurViewComponent);

export default BlurView;

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  passThrough: {
    pointerEvents: 'none',
  },
});
