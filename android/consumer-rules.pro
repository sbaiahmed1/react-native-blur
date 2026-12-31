# Consumer ProGuard/R8 rules shipped inside the AAR and applied automatically
# to any app that depends on @sbaiahmed1/react-native-blur.
#
# ReactNativeBlurView and ReactNativeProgressiveBlurView redirect the blur
# capture root by reflecting on the bundled QmBlurView library
# (com.qmdeve.blurview:core) by field name: mBaseBlurViewGroup,
# mDecorView, preDrawListener, mDifferentRoot and mForceRedraw. If R8 renames
# or removes those fields in a minified release build, the reflection throws
# NoSuchFieldException, the code silently falls back to capturing the whole
# activity decor view, and the app regresses to full-screen blur and
# navigation flicker (issue #89). Keep the library's classes and fields intact.
-keep class com.qmdeve.blurview.** { *; }

# The capture root is matched by class name (CaptureRoots.kt), so R8 must not rename react-native-screens' screens.
-keepnames class com.swmansion.rnscreens.Screen
-keepnames class com.swmansion.rnscreens.gamma.tabs.screen.TabsScreen
-keepnames class com.swmansion.rnscreens.gamma.tabs.TabScreen

# The window behind a Modal is copied without the list rows that no blur shows (PlainGroups.kt), and these containers on
# the way down to a list are matched by class name too.
-keepnames class com.swmansion.rnscreens.ScreenStack
-keepnames class androidx.fragment.app.FragmentContainerView
-keepnames class androidx.coordinatorlayout.widget.CoordinatorLayout
-keepclassmembers class androidx.coordinatorlayout.widget.CoordinatorLayout$LayoutParams {
  *** getBehavior();
}
-keepclassmembers class * extends androidx.coordinatorlayout.widget.CoordinatorLayout$Behavior {
  float getScrimOpacity(...);
}
-keepclassmembers class androidx.coordinatorlayout.widget.CoordinatorLayout$Behavior {
  float getScrimOpacity(...);
}
