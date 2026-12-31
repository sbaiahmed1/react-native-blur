package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WindowLayerTest {
  @Test fun oneReaderDrawsTheWindowItself() = assertFalse(WindowLayer.pays(1, 1000L, 100L))

  @Test fun readersOnTheSamePxShareTheLayer() = assertTrue(WindowLayer.pays(2, 200L, 100L))

  @Test fun readersNextToEachOtherDrawTheWindowThemselves() = assertFalse(WindowLayer.pays(2, 100L, 100L))

  @Test fun readersFarApartDrawTheWindowThemselves() = assertFalse(WindowLayer.pays(10, 1000L, 5000L))
}
