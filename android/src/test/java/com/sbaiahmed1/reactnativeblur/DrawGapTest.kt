package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DrawGapTest {
  private val gap = DrawGap()

  @Test fun theFirstDrawIsNotAfterAPause() = assertFalse(gap.isAfterPause(5000, 16f))

  @Test fun aDisplayWithoutARateCountsAsSixtyFrames() {
    for (rate in listOf(null, 0f, Float.NaN)) assertEquals(1000f / 60f, DrawGap.frameMs(rate), 0f)
    assertEquals(1000f / 90f, DrawGap.frameMs(90f), 0f)
  }

  @Test fun theFramesOfAnAnimationFollowEachOther() {
    gap.onDrawn(1000)
    assertFalse(gap.isAfterPause(1011, 11f))
    assertFalse(gap.isAfterPause(1016, 11f))
  }

  @Test fun aBlinkingCursorDrawsAfterAPause() {
    gap.onDrawn(1000)
    assertTrue(gap.isAfterPause(1500, 16f))
  }

  @Test fun aVideoAtHalfTheDisplayRateDrawsAfterAPause() {
    gap.onDrawn(1005)
    assertTrue(gap.isAfterPause(1033, 16.6f))
  }
}
