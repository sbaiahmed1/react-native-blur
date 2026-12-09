#import "ReactNativeBlurModule.h"

#if __has_include("ReactNativeBlur-Swift.h")
#import "ReactNativeBlur-Swift.h"
#else
#import <ReactNativeBlur/ReactNativeBlur-Swift.h>
#endif

@implementation ReactNativeBlurModule

RCT_EXPORT_MODULE(ReactNativeBlur)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (facebook::react::ModuleConstants<JS::NativeReactNativeBlur::Constants>)constantsToExport
{
  // Before React Native 0.84 the spec declares another type for getConstants.
  return (facebook::react::ModuleConstants<JS::NativeReactNativeBlur::Constants>)[self getConstants];
}

- (facebook::react::ModuleConstants<JS::NativeReactNativeBlur::Constants>)getConstants
{
  return facebook::react::typedConstants<JS::NativeReactNativeBlur::Constants>({
    .isLiquidGlassAvailable = [ReactNativeLiquidGlassViewHelper isLiquidGlassAvailable],
  });
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:(const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeReactNativeBlurSpecJSI>(params);
}

@end
