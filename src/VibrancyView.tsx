import React, { forwardRef, memo } from 'react';
import { Platform, StyleSheet } from 'react-native';
import type { ViewStyle, StyleProp, ViewProps } from 'react-native';
import ReactNativeVibrancyView, {
  type BlurType,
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
 * A component that applies a vibrancy effect to its content.
 *
 * On iOS, this uses UIVibrancyEffect.
 * On Android, it renders a BlurView of the same type.
 */
/**
 * Ref to the underlying native vibrancy view, or to the BlurView native view on Android.
 */
export type VibrancyViewRef = React.ComponentRef<
  typeof ReactNativeVibrancyView
>;

const VibrancyViewComponent = forwardRef<VibrancyViewRef, VibrancyViewProps>(
  (
    { blurType = 'xlight', blurAmount = 10, style, children, ...props },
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
