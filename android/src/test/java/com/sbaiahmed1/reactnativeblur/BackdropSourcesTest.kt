package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Test

class BackdropSourcesTest {
  @Test fun platformInTheActivityWindow() =
    assertEquals(SourceKind.PLATFORM, BackdropSources.kind(platform = true, activityWindow = true, nodeAccess = { true }))

  @Test fun platformNeedsNoFieldRead() =
    assertEquals(
      SourceKind.PLATFORM,
      BackdropSources.kind(platform = true, activityWindow = true, nodeAccess = { throw AssertionError("the field was read") })
    )

  @Test fun behindInAnotherWindow() =
    assertEquals(SourceKind.BEHIND, BackdropSources.kind(platform = true, activityWindow = false, nodeAccess = { true }))

  @Test fun platformWithAFallbackColor() =
    assertEquals(
      SourceKind.PLATFORM,
      BackdropSources.kind(platform = true, activityWindow = true, nodeAccess = { true }, fallbackColor = true)
    )

  @Test fun noneWithAFallbackColorWhenThePlatformIsOff() = assertNoneWithAFallbackColor(platform = false)

  @Test fun noneWithAFallbackColorInAnotherWindow() = assertNoneWithAFallbackColor(activityWindow = false)

  private fun assertNoneWithAFallbackColor(platform: Boolean = true, activityWindow: Boolean = true) =
    assertEquals(
      SourceKind.NONE,
      BackdropSources.kind(platform, activityWindow, { throw AssertionError("the field was read") }, fallbackColor = true)
    )

  @Test fun behindWhenThePlatformIsOff() =
    assertEquals(SourceKind.BEHIND, BackdropSources.kind(platform = false, activityWindow = true, nodeAccess = { true }))

  @Test fun softwareWhenTheNodeIsNotReadable() =
    assertEquals(SourceKind.SOFTWARE, BackdropSources.kind(platform = false, activityWindow = true, nodeAccess = { false }))

  @Test fun softwareInAnotherWindowWithoutTheField() =
    assertEquals(SourceKind.SOFTWARE, BackdropSources.kind(platform = true, activityWindow = false, nodeAccess = { false }))
}
