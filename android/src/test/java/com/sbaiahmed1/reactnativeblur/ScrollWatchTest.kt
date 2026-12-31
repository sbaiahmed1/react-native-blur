package com.sbaiahmed1.reactnativeblur

import com.sbaiahmed1.reactnativeblur.ScrollWatch.Bars
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScrollWatchTest {
  private val watch = ScrollWatch()
  private var now = 10_000L

  private fun frame(
    clean: Boolean = false, scroll: Int = 500, atEdge: Boolean = false, touched: Boolean = false, flung: Boolean = false, after: Long = 11
  ) {
    now += after
    watch.update(now, clean, scroll, atEdge, touched, flung)
  }

  @Test fun aListSeenForTheFirstTimeMayStretch() {
    frame()
    assertTrue(watch.mayStretch)
  }

  @Test fun aListThatAsksForNothingCannotStretch() {
    frame(clean = true, atEdge = true)
    assertFalse(watch.mayStretch)
  }

  @Test fun aListScrolledByCodeThroughAnEdgeCannotStretch() {
    frame(clean = true)
    frame(scroll = 0, atEdge = true)
    frame(scroll = 0, atEdge = true)
    frame(scroll = 7)
    assertFalse(watch.mayStretch)
  }

  @Test fun aPullAtAnEdgeStretchesUntilItsSpringEnds() {
    frame(clean = true)
    frame(scroll = 0, atEdge = true, touched = true)
    assertTrue(watch.mayStretch)
    frame(scroll = 0, atEdge = true, touched = true, after = 5_000)
    assertTrue(watch.mayStretch)
    frame(scroll = 0, atEdge = true, after = 100)
    assertTrue(watch.mayStretch)
    frame(scroll = 0, atEdge = true, after = ScrollWatch.STRETCH_MS)
    assertFalse(watch.mayStretch)
  }

  @Test fun aPullHeldWhileCodeScrollsAwayStillStretches() {
    frame(clean = true)
    frame(scroll = 0, atEdge = true, touched = true)
    frame(scroll = 300, touched = true, after = 5_000)
    assertTrue(watch.mayStretch)
  }

  @Test fun aFlingIntoAnEdgeStretches() {
    frame(clean = true)
    frame(scroll = 20, flung = true)
    assertFalse(watch.mayStretch)
    frame(scroll = 0, atEdge = true, flung = true)
    assertTrue(watch.mayStretch)
  }

  @Test fun aDragAwayFromTheEdgesCannotStretch() {
    frame(clean = true)
    frame(scroll = 510, touched = true)
    assertFalse(watch.mayStretch)
  }

  @Test fun barsShowRightAfterAMove() {
    frame()
    frame(scroll = 520)
    assertEquals(Bars.SHOWN, watch.bars(300, fades = true))
  }

  @Test fun barsAreUnknownOnceTheyMayFade() {
    frame()
    frame(scroll = 520)
    frame(scroll = 520, after = 300)
    assertEquals(Bars.UNKNOWN, watch.bars(300, fades = true))
  }

  @Test fun aMoveAfterALongGapLeavesTheBarsUnknown() {
    frame()
    frame(scroll = 520, after = 400)
    assertEquals(Bars.UNKNOWN, watch.bars(300, fades = true))
    frame(scroll = 530)
    assertEquals(Bars.SHOWN, watch.bars(300, fades = true))
  }

  @Test fun barsAreGoneAfterAListRests() {
    frame(clean = true)
    assertEquals(Bars.UNKNOWN, watch.bars(300, fades = true))
    frame(clean = true, after = ScrollWatch.BARS_MS)
    assertEquals(Bars.HIDDEN, watch.bars(300, fades = true))
    frame()
    assertEquals(Bars.UNKNOWN, watch.bars(300, fades = true))
  }

  @Test fun barsWithALongFadeDelayAreNotGoneBeforeIt() {
    frame(clean = true)
    frame(clean = true, after = ScrollWatch.BARS_MS)
    frame(clean = true, after = 19_999 - ScrollWatch.BARS_MS)
    assertEquals(Bars.UNKNOWN, watch.bars(5_000, fades = true))
    frame(clean = true, after = 1)
    assertEquals(Bars.HIDDEN, watch.bars(5_000, fades = true))
  }

  @Test fun barsThatNeverFadeStayAfterAListRests() {
    frame(clean = true)
    frame(clean = true, after = ScrollWatch.BARS_MS)
    assertEquals(Bars.SHOWN, watch.bars(300, fades = false))
  }

  private fun read(scroll: Int, after: Long = 11): Boolean {
    now += after
    watch.beginRead()
    val ahead = watch.isAhead(now, scroll)
    if (!ahead) watch.update(now, watch.wasClean, scroll, false, false, watch.wasFlung)
    return ahead
  }

  @Test fun aWindowBehindThatDrewTwiceKeepsWhatEitherDrawAskedFor() {
    watch.beforeDraw(clean = false, flung = true)
    watch.beforeDraw(clean = true, flung = false)
    watch.beginRead()
    assertFalse(watch.wasClean)
    assertTrue(watch.wasFlung)
  }

  @Test fun aWindowBehindForgetsWhatWasReadAlready() {
    watch.beforeDraw(clean = false, flung = true)
    watch.beginRead()
    watch.beforeDraw(clean = true, flung = false)
    watch.beginRead()
    assertTrue(watch.wasClean)
    assertFalse(watch.wasFlung)
  }

  @Test fun aWindowBehindThatDidNotDrawIsClean() {
    watch.beforeDraw(clean = false, flung = false)
    watch.beginRead()
    watch.beginRead()
    assertTrue(watch.wasClean)
  }

  @Test fun aScrollThatIsNotDrawnYetIsAhead() {
    assertFalse(read(500))
    assertTrue(read(700))
    // The window draws for something else.
    watch.beforeDraw(clean = true, flung = false)
    assertTrue(read(700))
    watch.beforeDraw(clean = false, flung = false)
    assertFalse(read(700))
    assertFalse(read(700))
  }

  @Test fun aScrollIsNotAheadForLong() {
    read(500)
    assertTrue(read(700))
    assertFalse(read(700, after = 200))
  }
}
