package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StillViewsTest {
  private val still = StillViews()

  @Test fun viewsSeenForTheFirstTimeAreNotStill() {
    assertFalse(still.areStill(1, 5_000))
    assertFalse(still.areStill(1, 5_000 + StillViews.SETTLE_MS - 1))
    assertTrue(still.areStill(1, 5_000 + StillViews.SETTLE_MS))
  }

  @Test fun aChangeStartsTheWaitAgain() {
    still.areStill(1, 0)
    assertTrue(still.areStill(1, 2_000))
    assertFalse(still.areStill(2, 2_010))
    assertFalse(still.areStill(1, 2_020))
    assertFalse(still.areStill(1, 2_020 + StillViews.SETTLE_MS - 1))
    assertTrue(still.areStill(1, 2_020 + StillViews.SETTLE_MS))
  }
}
