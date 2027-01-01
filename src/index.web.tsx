// Web entry point. Published web bundles reach this file through the
// "browser" condition in package.json's exports; source consumers (like the
// example app) reach the per-component .web.tsx files through Metro's
// platform-extension resolution instead. Every runtime import below names its
// .web module explicitly so the compiled output (which carries exact .js
// specifiers) resolves under any bundler; type-only re-exports from the native
// modules are erased at compile time and pull in no native code.

export type { BlurType } from './ReactNativeBlurViewNativeComponent';

export { BlurView as default, BlurView } from './BlurView.web';
export type { BlurViewProps, BlurViewRef } from './BlurView.web';

export type { GlassType } from './ReactNativeLiquidGlassViewNativeComponent';

export { LiquidGlassView } from './LiquidGlassView.web';
export type {
  LiquidGlassViewProps,
  LiquidGlassViewRef,
} from './LiquidGlassView.web';

export type {
  ProgressiveBlurDirection,
  ProgressiveBlurFadeCurve,
} from './ReactNativeProgressiveBlurViewNativeComponent';

export { ProgressiveBlurView } from './ProgressiveBlurView.web';
export type {
  ProgressiveBlurViewProps,
  ProgressiveBlurViewRef,
} from './ProgressiveBlurView.web';

export { LiquidGlassContainer } from './LiquidGlassContainer.web';
export type {
  LiquidGlassContainerProps,
  LiquidGlassContainerRef,
} from './LiquidGlassContainer.web';

export type { ValueChangeEvent } from './ReactNativeBlurSwitchNativeComponent';

export { BlurSwitch } from './BlurSwitch.web';
export type { BlurSwitchProps } from './BlurSwitch.web';

export type { VibrancyEffectStyle } from './ReactNativeVibrancyViewNativeComponent';

export { VibrancyView } from './VibrancyView.web';
export type { VibrancyViewProps, VibrancyViewRef } from './VibrancyView.web';

export {
  isLiquidGlassAvailable,
  useLiquidGlassAvailable,
} from './platformSupport.web';
