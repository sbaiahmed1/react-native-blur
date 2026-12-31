package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BackdropWalksTest {
  @Test
  fun aHostThatNeverRecordedIsWalkedOnce() {
    val walks = BackdropWalks()
    assertEquals(1, walks[3])
    walks[3] = 5
    assertEquals(5, walks[3])
    walks.forget(3)
    assertEquals(1, walks[3])
  }

  @Test
  fun aChainStopsMultiplyingAtTheLimit() {
    val places = 4
    var walks = 1
    repeat(20) {
      val below = 1 + walks
      walks = if (BackdropWalks.fits(below, places)) below * places else below
      assertTrue(walks <= BackdropWalks.MAX_WALKS + it + 1)
    }
  }

  @Test
  fun hostsPastTheLimitKeepEveryHostAboveThemPastIt() {
    val walks = BackdropWalks()
    walks[1] = 1_000_000
    walks[2] = 3
    assertFalse(BackdropWalks.fits(1 + walks[1], 1))
    assertEquals(walks[1] + 3 + 1, walks.sum(listOf(1, 2, 3)))
  }

  @Test
  fun aLongStackDoesNotOverflow() {
    assertFalse(BackdropWalks.fits(Int.MAX_VALUE, 4))
  }
}
