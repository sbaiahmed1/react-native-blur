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
    val seen = ArrayList<Int>()
    repeat(20) {
      val below = 1 + walks
      walks = if (BackdropWalks.fits(below, places)) below * places else below
      seen.add(walks)
    }
    assertEquals(listOf(8, 36, 37, 38), seen.take(4))
    assertEquals(54, seen.last())
  }

  @Test
  fun hostsPastTheLimitKeepEveryHostAboveThemPastIt() {
    val walks = BackdropWalks()
    walks[1] = 1_000_000
    walks[2] = 3
    assertEquals(BackdropWalks.MAX_WALKS + 1, walks[1])
    assertFalse(BackdropWalks.fits(1 + walks[1], 1))
    assertEquals(walks[1] + 3 + 1, walks.sum(listOf(1, 2, 3)))
  }

  @Test
  fun aLongStackDoesNotOverflow() {
    assertFalse(BackdropWalks.fits(Int.MAX_VALUE, 4))
  }

  @Test
  fun aWindowIsCopiedOnlyWhenItIsWalkedOften() {
    assertFalse(BackdropWalks.payForCopy(0))
    assertFalse(BackdropWalks.payForCopy(7))
    assertTrue(BackdropWalks.payForCopy(8))
  }

  @Test
  fun walksOfBlursInTheWindowItselfDoNotCountAsDrawsOfIt() {
    assertEquals(1, BackdropWalks.windowDraws(8, 8))
    assertEquals(10, BackdropWalks.windowDraws(10, 1))
    assertFalse(BackdropWalks.payForCopy(BackdropWalks.windowDraws(8, 8)))
  }
}
