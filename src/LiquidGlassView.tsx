import React, { forwardRef, memo, useMemo } from 'react';
import { Platform } from 'react-native';
import type { ColorValue, ViewStyle, StyleProp, ViewProps } from 'react-native';
import ReactNativeLiquidGlassView, {
  type GlassType,
} from './ReactNativeLiquidGlassViewNativeComponent';
import BlurView from './BlurView';
import { FALLBACK_BLUR_AMOUNT, getFallbackOverlayColor } from './colorUtils';
import { isLiquidGlassAvailable } from './platformSupport';

export interface LiquidGlassViewProps extends ViewProps {
  /**
   * @description The type of glass effect to apply
   *
   * @default 'clear'
   *
   * @platform iOS 26+, Android 13+, Web
   */
  glassType?: GlassType;

  /**
   * @description The tint color of the glass effect. Accepts hex color strings
   * like '#FFFFFF' or color names, and any CSS color on the web. Where the
   * view draws its blur fallback, it tints the fallback instead
   *
   * @default 'transparent'
   *
   * @platform iOS 26+, Android 13+, Web (fallback tint everywhere)
   */
  glassTintColor?: ColorValue;

  /**
   * @description How strongly the tint colors the glass (0-1): the tint's own
   * alpha is multiplied by it. Where the view draws its blur fallback, it
   * scales a tint given as a hex color. Any other color is drawn as it is
   *
   * @default 1.0
   *
   * @platform iOS 26+, Android 13+, Web (fallback tint everywhere)
   */
  glassOpacity?: number;

  /**
   * @description A color to draw instead of the glass and its tint where Android does
   * not blur the view itself: before Android 17 QPR2, inside a `Modal`, in
   * a software layer, or without `ReactNativeBlur_platformBackdrop`.
   * It saves the work of the library's own blur there. Leave it out to keep
   * that blur.
   *
   * @default undefined
   *
   * @platform Android
   */
  androidFallback?: ColorValue;

  /**
   * @description Fallback color when reduced transparency is enabled or on
   * older iOS versions
   *
   * @default '#FFFFFF'
   *
   * @platform iOS
   */
  reducedTransparencyFallbackColor?: ColorValue;

  /**
   * @description Whether the glass view should be interactive. On Android this
   * toggles an iOS-style press-scale animation. On the web the glass grows by
   * 2% while it is pressed and is lit under the pointer. No effect on the
   * blur fallback (iOS < 26, Android < 13, a browser that cannot draw the
   * glass)
   *
   * @default true
   *
   * @platform iOS 26+, Android 13+, Web
   */
  isInteractive?: boolean;

  /**
   * @description Whether the glass view should ignore safe area insets
   *
   * @default true
   *
   * @platform iOS
   */
  ignoreSafeArea?: boolean;

  /**
   * @description Style object for the liquid glass view
   *
   * @default undefined
   */
  style?: StyleProp<ViewStyle>;

  /**
   * Child components to render inside the liquid glass view
   *
   * @default undefined
   */
  children?: React.ReactNode;
}

/**
 * Ref to the underlying native liquid glass view, or to the BlurView native view on the fallback path.
 */
export type LiquidGlassViewRef = React.ComponentRef<
  typeof ReactNativeLiquidGlassView
>;

/**
 * A Liquid Glass view component that provides liquid glass effects.
 *
 * On iOS 26+ this uses the UIKit UIGlassEffect API. On Android 13+ it renders
 * native liquid glass with the AndroidLiquidGlassView AGSL shader
 * (refraction, dispersion, blur and shader-modulated tint on the GPU). When
 * reduced transparency is enabled on iOS it falls back to a solid color
 * background. On the web (`LiquidGlassView.web.tsx`) an SVG filter bends
 * what is behind the view at its rim, with a look fitted to UIGlassEffect.
 *
 * **Platform Support:**
 * - iOS 26+: Native glass effect with full functionality
 * - Android 13+: Native glass effect (container merging not supported)
 * - Web: Glass drawn with an SVG filter in Chromium, Safari and Firefox
 * - iOS < 26, Android < 13, server-side rendering and a browser that cannot
 *   draw the glass: Fallback to a BlurView approximation
 *
 * Children render inside the glass view, above the glass.
 *
 * @example
 * ```tsx
 * import { LiquidGlassView } from '@sbaiahmed1/react-native-blur';
 *
 * <LiquidGlassView
 *   glassType="clear"
 *   glassTintColor="#007AFF"
 *   glassOpacity={0.8}
 *   style={{ flex: 1 }}
 * >
 *   <Text>Content on top of liquid glass</Text>
 *   <Button title="Interactive Button" onPress={() => {}} />
 * </LiquidGlassView>
 * ```
 *
 * @platform iOS, Android, Web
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
      reducedTransparencyFallbackColor = '#FFFFFF',
      isInteractive = true,
      ignoreSafeArea = true,
      style,
      children,
      ...props
    },
    ref
  ) => {
    const fallbackOverlayColor = useMemo(
      () => getFallbackOverlayColor(glassTintColor, glassOpacity),
      [glassTintColor, glassOpacity]
    );

    // Without native glass, a strong, lightly tinted blur stands in for it.
    if (!isLiquidGlassAvailable()) {
      return (
        <BlurView
          ref={ref}
          // "regular" is a subtle (~14% white) overlay. The default "xlight" is
          // ~55% opaque and would make the fallback look like a solid panel.
          blurType="regular"
          blurAmount={FALLBACK_BLUR_AMOUNT}
          // On Android the fallback color replaces the glass and its tint.
          overlayColor={
            Platform.OS === 'android' && props.androidFallback != null
              ? undefined
              : fallbackOverlayColor
          }
          reducedTransparencyFallbackColor={reducedTransparencyFallbackColor}
          ignoreSafeArea={ignoreSafeArea}
          style={style}
          {...props}
        >
          {children}
        </BlurView>
      );
    }

    return (
      <ReactNativeLiquidGlassView
        ref={ref}
        glassType={glassType}
        glassTintColor={glassTintColor}
        glassOpacity={glassOpacity}
        reducedTransparencyFallbackColor={reducedTransparencyFallbackColor}
        isInteractive={isInteractive}
        ignoreSafeArea={ignoreSafeArea}
        style={style}
        {...props}
      >
        {children}
      </ReactNativeLiquidGlassView>
    );
  }
);

LiquidGlassViewComponent.displayName = 'LiquidGlassView';

export const LiquidGlassView: React.NamedExoticComponent<
  LiquidGlassViewProps & React.RefAttributes<LiquidGlassViewRef>
> = memo(LiquidGlassViewComponent);

export default LiquidGlassView;
