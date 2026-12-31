package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GlassGroupsTest {
  private val root = Any()
  private val list = Any()
  private val out = IntArray(2)

  private fun matrix(scale: Float = 1f, x: Float = 0f, y: Float = 0f) = floatArrayOf(scale, 0f, x, 0f, scale, y, 0f, 0f, 1f)

  @Test fun pathsShareTheirEntriesDownToTheFirstDifference() {
    assertEquals(2, GlassGroups.sharedLength(listOf(listOf(root, list, Any(), Any()), listOf(root, list, Any()))))
  }

  @Test fun aPathKeepsItsLastEntryForItself() {
    assertEquals(1, GlassGroups.sharedLength(listOf(listOf(root, list))))
  }

  @Test fun aMoveByWholePxIsAnOffset() {
    assertTrue(GlassGroups.wholeOffset(matrix(x = 12f, y = -7f), out))
    assertArrayEquals(intArrayOf(12, -7), out)
  }

  @Test fun aScaleOrAPartOfAPxIsNotAWholeOffset() {
    assertFalse(GlassGroups.wholeOffset(matrix(scale = 0.5f), out))
    assertFalse(GlassGroups.wholeOffset(matrix(y = 3.5f), out))
  }

  @Test fun rowsShareACaptureAndButtonsInOppositeCornersDoNot() {
    assertTrue(GlassGroups.isDense(1000, 1200, 8L * 1000 * 120))
    assertFalse(GlassGroups.isDense(1080, 2200, 2L * 116 * 116))
  }

  @Test fun aHeaderAndAFooterKeepTheirOwnCaptures() {
    assertFalse(GlassGroups.isDense(1080, 2400, 2L * 1080 * 300))
  }
}
