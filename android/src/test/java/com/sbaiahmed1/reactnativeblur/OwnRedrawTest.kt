package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OwnRedrawTest {
  private val redraw = OwnRedraw()
  private var now = 1000L

  private fun pass(dirty: Boolean, asks: Boolean): Boolean {
    now += 16
    redraw.beginPass(dirty, now)
    return redraw.skips.also { redraw.onDraw(asks, now) }
  }

  @Test fun aCleanPassAfterAnOwnInvalidationIsSkippedOnce() {
    assertFalse(pass(dirty = true, asks = true))
    assertTrue(pass(dirty = false, asks = false))
    assertFalse(pass(dirty = false, asks = false))
  }

  @Test fun aPassWithSomethingNewIsNeverSkipped() {
    pass(dirty = true, asks = true)
    assertFalse(pass(dirty = true, asks = true))
  }

  @Test fun aCleanPassFromElsewhereIsNotSkipped() {
    pass(dirty = true, asks = false)
    assertFalse(pass(dirty = false, asks = false))
  }

  @Test fun aPassCancelledBeforeItsDrawIsStillSkippedLater() {
    pass(dirty = true, asks = true)
    redraw.beginPass(false, now + 16)
    redraw.beginPass(false, now + 32)
    assertTrue(redraw.skips)
  }

  @Test fun theOneAfterAPassThatTurnedDirtyIsNotSkipped() {
    pass(dirty = true, asks = true)
    assertTrue(pass(dirty = false, asks = true))
    assertFalse(pass(dirty = false, asks = false))
  }

  @Test fun aPassLongAfterTheInvalidationIsNotSkipped() {
    pass(dirty = true, asks = true)
    now += 1000
    assertFalse(pass(dirty = false, asks = false))
  }
}
