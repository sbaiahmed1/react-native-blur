import React, { forwardRef, memo } from 'react';
import { Platform, StyleSheet } from 'react-native';
import type { ViewStyle, StyleProp, ViewProps } from 'react-native';
import ReactNativeVibrancyView, {
  type BlurType,
  type VibrancyEffectStyle,
} from './ReactNativeVibrancyViewNativeComponent';
import BlurView from './BlurView';

export interface VibrancyViewProps extends ViewProps {
  /**
   * @description The type of blur effect to apply
   *
   * @default 'xlight'
   */
  blurType?: BlurType;

  /**
   * @description The intensity of the blur effect (0-100)
   *
   * @default 10
   */
  blurAmount?: number;

  /**
   * @description The `UIVibrancyEffectStyle` to draw the content with
   * - 'none': the default vibrancy of the blur type, which is 'secondaryLabel' for the system materials
   * - 'label', 'secondaryLabel', 'tertiaryLabel', 'quaternaryLabel': for text and symbols, from most to least prominent
   * - 'fill', 'secondaryFill', 'tertiaryFill': for large filled shapes, from most to least prominent
   * - 'separator': for thin separator lines
   *
   * Needs a `system*` or 'extraDark' `blurType`. UIKit ignores it with 'light', 'dark',
   * 'xlight' (the default), 'regular' and 'prominent'.
   * Every style but 'label' ignores the color of the content and uses only its alpha.
   *
   * Android and the web ignore it.
   *
   * @default 'none'
   *
   * @platform ios
   */
  effectStyle?: VibrancyEffectStyle;

  /**
   * @description style object for the vibrancy view
   *
   * @default undefined
   */
  style?: StyleProp<ViewStyle>;

  /**
   * @description Child components to render inside the vibrancy view
   *
   * @default undefined
   */
  children?: React.ReactNode;
}

/**
 * Ref to the underlying native vibrancy view, or to the BlurView native view on Android.
 */
export type VibrancyViewRef = React.ComponentRef<
  typeof ReactNativeVibrancyView
>;

/**
 * A component that applies a vibrancy effect to its content.
 *
 * On iOS, this uses UIVibrancyEffect.
 * On Android, it renders a BlurView of the same type.
 */
const VibrancyViewComponent = forwardRef<VibrancyViewRef, VibrancyViewProps>(
  (
    {
      blurType = 'xlight',
      blurAmount = 10,
      effectStyle = 'none',
      style,
      children,
      ...props
    },
    ref
  ) => {
    if (Platform.OS === 'android') {
      return (
        <BlurView
          ref={ref}
          blurType={blurType}
          blurAmount={blurAmount}
          style={style}
          {...props}
        >
          {children}
        </BlurView>
      );
    }
    return (
      <ReactNativeVibrancyView
        ref={ref}
        blurType={blurType}
        blurAmount={blurAmount}
        effectStyle={effectStyle}
        style={[styles.container, style]}
        {...props}
      >
        {children}
      </ReactNativeVibrancyView>
    );
  }
);

VibrancyViewComponent.displayName = 'VibrancyView';

export const VibrancyView: React.NamedExoticComponent<
  VibrancyViewProps & React.RefAttributes<VibrancyViewRef>
> = memo(VibrancyViewComponent);

const styles = StyleSheet.create({
  container: {
    backgroundColor: 'transparent',
  },
});

export default VibrancyView;
