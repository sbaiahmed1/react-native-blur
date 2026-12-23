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

  @Test fun behindInASoftwareLayer() =
    assertEquals(
      SourceKind.BEHIND,
      BackdropSources.kind(platform = true, activityWindow = true, nodeAccess = { true }, softwareLayer = true)
    )

  @Test fun softwareInASoftwareLayerWithoutTheField() =
    assertEquals(
      SourceKind.SOFTWARE,
      BackdropSources.kind(platform = true, activityWindow = true, nodeAccess = { false }, softwareLayer = true)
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

  @Test fun noneWithAFallbackColorInASoftwareLayer() = assertNoneWithAFallbackColor(softwareLayer = true)

  private fun assertNoneWithAFallbackColor(platform: Boolean = true, activityWindow: Boolean = true, softwareLayer: Boolean = false) =
    assertEquals(
      SourceKind.NONE,
      BackdropSources.kind(platform, activityWindow, { throw AssertionError("the field was read") }, softwareLayer, fallbackColor = true)
    )

  @Test fun behindWhenThePlatformIsOff() =
    assertEquals(SourceKind.BEHIND, BackdropSources.kind(platform = false, activityWindow = true, nodeAccess = { true }))

  @Test fun softwareWhenTheNodeIsNotReadable() =
    assertEquals(SourceKind.SOFTWARE, BackdropSources.kind(platform = false, activityWindow = true, nodeAccess = { false }))

  @Test fun softwareInAnotherWindowWithoutTheField() =
    assertEquals(SourceKind.SOFTWARE, BackdropSources.kind(platform = true, activityWindow = false, nodeAccess = { false }))
}
