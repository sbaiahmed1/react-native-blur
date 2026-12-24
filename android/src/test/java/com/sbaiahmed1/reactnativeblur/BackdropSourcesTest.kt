package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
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

  private fun drawsFallback(wantsBlur: Boolean = true, hardware: Boolean = true, platform: Boolean = false, awaits: Boolean = false) =
    BackdropSources.drawsFallback(wantsBlur, hardware, platform) { awaits }

  @Test fun fallbackOnASoftwareCanvasEvenWithThePlatform() {
    assertTrue(drawsFallback(hardware = false, platform = true))
    assertTrue(drawsFallback(hardware = false, awaits = true))
  }

  @Test fun blurOnAHardwareCanvasWithThePlatform() = assertFalse(drawsFallback(platform = true))

  @Test fun fallbackOnAHardwareCanvasWithoutThePlatform() = assertTrue(drawsFallback())

  @Test fun noFallbackBeforeThePlatformIsPicked() = assertFalse(drawsFallback(awaits = true))

  @Test fun noFallbackWithoutABlur() {
    assertFalse(drawsFallback(wantsBlur = false))
    assertFalse(drawsFallback(wantsBlur = false, hardware = false))
  }
}
