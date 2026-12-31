package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SheetLayoutTest {
  private val layout = SheetLayout(scale = 2, padding = 32)

  @Test fun cellsAndHostsStackWithoutOverlapping() {
    assertEquals(0, layout.add(100, 50))
    assertEquals(1, layout.add(80, 40))
    assertEquals(32f, layout.cells[1], 0f)
    assertTrue(layout.cells[5] >= layout.cells[3] + 64f)
  }

  @Test fun aHostThatWouldPassTheLargestTextureDoesNotFit() {
    assertEquals(0, layout.add(100, 8000))
    assertEquals(-1, layout.add(100, 200))
    assertEquals(1, layout.count)
  }

  @Test fun aFullSheetTakesNoMoreHosts() {
    repeat(SheetLayout.MAX_HOSTS) { assertEquals(it, layout.add(10, 10)) }
    assertEquals(-1, layout.add(10, 10))
  }

  @Test fun clearEmptiesTheSheet() {
    layout.add(100, 50)
    layout.clear()
    assertEquals(0, layout.count)
    assertEquals(0f, layout.cells[3], 0f)
  }

  @Test fun aHostTallerThanASheetGetsOneOfItsOwn() {
    val layout = SheetLayout(2, 18)
    org.junit.Assert.assertEquals(0, layout.add(400, 10000))
    org.junit.Assert.assertEquals(-1, layout.add(400, 100))
  }
}
