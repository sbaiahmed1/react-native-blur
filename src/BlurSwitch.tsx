import React, {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Platform, StyleSheet, Switch } from 'react-native';
import type { ViewStyle, StyleProp, ColorValue, ViewProps } from 'react-native';
import ReactNativeBlurSwitch, {
  Commands,
} from './ReactNativeBlurSwitchNativeComponent';
import { warnOnce } from './warnOnce';

type NativeBlurSwitchProps = React.ComponentProps<typeof ReactNativeBlurSwitch>;

/** @deprecated 8.0 removes BlurSwitch. Use React Native's Switch. */
export interface BlurSwitchProps extends ViewProps {
  /**
   * @description The current value of the switch
   *
   * @default false
   */
  value?: boolean;

  /**
   * @description Callback invoked when the switch value changes
   *
   * @default undefined
   */
  onValueChange?: (value: boolean) => void;

  /**
   * @description The intensity of the blur effect (0-100)
   *
   * @platform Android
   *
   * @default 10
   */
  blurAmount?: number;

  /**
   * @description The number of blur interactions to perform for a smoother
   * effect (1-15)
   *
   * @default 5
   *
   * @platform Android
   */
  blurRounds?: number;

  /**
   * @description The color of the switch thumb
   *
   * @platform iOS, Web
   * @default '#FFFFFF'
   */
  thumbColor?: ColorValue;

  /**
   * @description The track colors for off and on states
   *
   * Note: On Android, you only need to set the `true` (base) color.
   * QmBlurView will automatically calculate the on/off state colors.
   * The `false` color is only used on iOS and web.
   *
   * @default { false: '#E5E5EA', true: '#34C759' }
   */
  trackColor?: {
    false?: ColorValue;
    true?: ColorValue;
  };

  /**
   * @description Whether the switch is disabled
   *
   * @default false
   */
  disabled?: boolean;

  /**
   * @description Style object for the switch view
   *
   * @default undefined
   */
  style?: StyleProp<ViewStyle>;
}

/**
 * A cross-platform blur switch component.
 *
 * @deprecated 8.0 removes BlurSwitch. Use React Native's Switch, which iOS and web already render.
 *
 * On iOS and web, this uses React Native's Switch component.
 * On Android, this uses QmBlurView's BlurSwitchButtonView for blur effects.
 *
 * Note: On Android, you only need to set the base color (`trackColor.true`),
 * and QmBlurView will automatically calculate the colors for on/off states.
 * The `thumbColor` and `trackColor.false` props are only supported on iOS and web.
 *
 * @example
 * ```tsx
 * <BlurSwitch
 *   value={isEnabled}
 *   onValueChange={setIsEnabled}
 *   blurAmount={20}
 *   trackColor={{ true: '#34C759' }}
 * />
 * ```
 */
const BlurSwitchComponent: React.FC<BlurSwitchProps> = ({
  value = false,
  blurAmount = 10,
  blurRounds = 5,
  onValueChange,
  thumbColor = '#FFFFFF',
  trackColor = { false: '#E5E5EA', true: '#34C759' },
  disabled = false,
  style,
  ...props
}) => {
  warnOnce(
    'BlurSwitch',
    "[react-native-blur] BlurSwitch is deprecated and will be removed in 8.0. Use React Native's Switch, which iOS and web already render."
  );
  const nativeRef =
    useRef<React.ComponentRef<typeof ReactNativeBlurSwitch>>(null);
  // A new object records every native event, including repeated rejected toggles.
  const [native, setNative] = useState<{ value: boolean } | null>(null);
  const handleNativeValueChange = useCallback<
    NonNullable<NativeBlurSwitchProps['onValueChange']>
  >(
    (event) => {
      onValueChange?.(event.nativeEvent.value);
      setNative({ value: event.nativeEvent.value });
    },
    [onValueChange]
  );

  useLayoutEffect(() => {
    if (native != null && native.value !== value && nativeRef.current != null) {
      Commands.setNativeValue(nativeRef.current, value);
    }
  }, [native, value]);

  if (Platform.OS === 'ios') {
    return (
      <Switch
        value={value}
        onValueChange={onValueChange}
        thumbColor={thumbColor}
        trackColor={trackColor}
        disabled={disabled}
        style={style}
        {...props}
      />
    );
  }

  return (
    <ReactNativeBlurSwitch
      style={[styles.switch, style]}
      value={value}
      onValueChange={handleNativeValueChange}
      blurAmount={blurAmount}
      blurRounds={blurRounds}
      thumbColor={thumbColor}
      trackColorOff={trackColor?.false}
      trackColorOn={trackColor?.true}
      disabled={disabled}
      {...props}
      ref={nativeRef}
    />
  );
};

BlurSwitchComponent.displayName = 'BlurSwitch';

/** @deprecated 8.0 removes BlurSwitch. Use React Native's Switch. */
export const BlurSwitch = memo(BlurSwitchComponent);

const styles = StyleSheet.create({
  switch: {
    width: 65,
    height: 36,
  },
});

export default BlurSwitch;
