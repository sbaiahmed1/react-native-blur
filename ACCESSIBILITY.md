# Accessibility

`@sbaiahmed1/react-native-blur` draws blur, vibrancy and liquid glass behind an app's content. These effects lower the contrast of whatever sits on top of them, so this page says what the library does for accessibility, what it leaves to the app, and where it falls short.

## Commitment

The library aims to respect the accessibility settings of each platform and to stay out of the way of assistive technologies. Accessibility barriers are treated as bugs.

This is not a conformance claim. The library has not been audited against WCAG or any other standard.

## What the library does

- **Reduce Transparency on iOS.** `BlurView`, `ProgressiveBlurView` and `LiquidGlassView` show the solid `reducedTransparencyFallbackColor` instead of the effect when **Settings > Accessibility > Display & Text Size > Reduce Transparency** is on. This also applies to native glass on iOS 26 and to the blur fallback on earlier versions. The views follow the setting while they are mounted, so the effect comes back when the setting is turned off. A `BlurView` or `ProgressiveBlurView` with a `blurAmount` of `0` stays clear and does not show the fallback color, because there is no blur to replace.
- **Accessibility props.** Every component takes React Native's `ViewProps`, including `accessible`, `accessibilityLabel`, `accessibilityRole` and `testID`, on every platform and in every fallback. The props apply to the view that holds the children.
- **No accessibility elements of its own.** The effect views add no labels, roles or focus stops. Screen readers read the children as they would in a plain `View`.

## Supported environments

| Platform | Minimum version |
| --- | --- |
| React Native | 0.80+ (New Architecture) |
| iOS | 15.1+ |
| Android | API 24+ |
| Web | react-native-web, in a browser with `backdrop-filter` |

## What the app must do

- **Check contrast.** Text and icons over a blur or glass change contrast with the content behind them. Test with the lightest and darkest backgrounds the view can sit on, and add an `overlayColor` or a tint where the contrast is too low.
- **Set the fallback color.** `reducedTransparencyFallbackColor` is white by default. Set it to a color that keeps the content readable in both light and dark appearance.
- **Label interactive content.** Buttons and controls placed inside an effect view need their own labels and roles.

## Known limitations

- **Android has no reduced transparency fallback.** The library ignores `reducedTransparencyFallbackColor` on Android and reads no system setting to turn an effect off.
- **The web ignores `reducedTransparencyFallbackColor`.** The components do not read the `prefers-reduced-transparency` or `prefers-contrast` media queries.
- **`VibrancyView` and `LiquidGlassContainer` have no fallback color prop.**
- **Increase Contrast and Reduce Motion are not handled.** The library does not change an effect for either setting.
- **Contrast is not checked.** The library cannot tell whether the content on top of an effect is readable.
- **`BlurSwitch` is deprecated** and 8.0 removes it. Use React Native's `Switch`.

## Report a barrier

If the library makes an app harder to use with an assistive technology or an accessibility setting, [open a bug report](https://github.com/sbaiahmed1/react-native-blur/issues/new/choose). Include:

- the platform and OS version,
- the component and its props,
- the assistive technology or setting in use, such as VoiceOver, TalkBack or Reduce Transparency,
- what happened and what you expected.

For questions about making a design accessible with these components, use [Discussions](https://github.com/sbaiahmed1/react-native-blur/discussions).
