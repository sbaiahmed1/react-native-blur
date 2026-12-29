import React, { forwardRef, memo } from 'react';
import { Platform, View, type ViewProps } from 'react-native';
import ReactNativeLiquidGlassContainer from './ReactNativeLiquidGlassContainerNativeComponent';
import { isLiquidGlassAvailable } from './platformSupport';

export interface LiquidGlassContainerProps extends ViewProps {
  /**
   * @description How close two glass views must come to merge into one shape.
   * On the web they start to reach for each other when the gap between them
   * is under 0.7 of it. With 0 nothing merges, not even views that touch
   *
   * @default 0
   *
   * @platform iOS 26+, Web
   */
  spacing?: number;
}

/**
 * Ref to the underlying native glass container, or to the plain View on the fallback path.
 */
export type LiquidGlassContainerRef = React.ComponentRef<
  typeof ReactNativeLiquidGlassContainer
>;

/**
 * LiquidGlassContainer component
 *
 * A container whose LiquidGlassView children merge into one shape when they
 * come closer than `spacing` allows. On iOS 26+ it applies UIKit's
 * UIGlassContainerEffect. On the web (`LiquidGlassContainer.web.tsx`) it
 * draws the merged shape itself, wherever LiquidGlassView draws glass.
 *
 * On Android, on iOS < 26 and in a browser that cannot draw the glass it is a
 * plain View, and each LiquidGlassView inside draws its own glass.
 *
 * @platform iOS 26+, Web
 *
 * @example
 * ```tsx
 * <LiquidGlassContainer spacing={20} style={{ flex: 1 }}>
 *   <Text>Content inside glass container</Text>
 * </LiquidGlassContainer>
 * ```
 */
const LiquidGlassContainerComponent = forwardRef<
  LiquidGlassContainerRef,
  LiquidGlassContainerProps
>(({ spacing = 0, style, children, ...rest }, ref) => {
  const isCompatibleIOS = Platform.OS === 'ios' && isLiquidGlassAvailable();

  if (!isCompatibleIOS) {
    // Fallback to regular View on non-iOS platforms or older iOS versions
    return (
      <View ref={ref} style={style} {...rest}>
        {children}
      </View>
    );
  }

  return (
    <ReactNativeLiquidGlassContainer
      ref={ref}
      spacing={spacing}
      style={style}
      {...rest}
    >
      {children}
    </ReactNativeLiquidGlassContainer>
  );
});

LiquidGlassContainerComponent.displayName = 'LiquidGlassContainer';

export const LiquidGlassContainer: React.NamedExoticComponent<
  LiquidGlassContainerProps & React.RefAttributes<LiquidGlassContainerRef>
> = memo(LiquidGlassContainerComponent);

export default LiquidGlassContainer;
