package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Test

class FadeCurveTest {

  @Test fun fromString() {
    assertEquals(FadeCurve.SMOOTH, FadeCurve.fromString("smooth"))
    assertEquals(FadeCurve.SMOOTH, FadeCurve.fromString("SMOOTH"))
    assertEquals(FadeCurve.EASE_IN, FadeCurve.fromString("easeIn"))
    assertEquals(FadeCurve.EASE_IN, FadeCurve.fromString(null))
    assertEquals(FadeCurve.EASE_IN, FadeCurve.fromString(""))
    assertEquals(FadeCurve.EASE_IN, FadeCurve.fromString("foo"))
  }

  @Test fun alphaAtTheMiddle() {
    assertEquals(0.125f, FadeCurve.EASE_IN.alpha(0.5f), 0.0001f)
    assertEquals(0.5f, FadeCurve.SMOOTH.alpha(0.5f), 0.0001f)
  }

  @Test fun smoothKeepsMoreBlurNearThePlateau() {
    // Measured from the blurred side: 10, 20, 30, 50, 70 and 90% into the fade.
    val into = floatArrayOf(0.1f, 0.2f, 0.3f, 0.5f, 0.7f, 0.9f)
    val smooth = floatArrayOf(0.972f, 0.896f, 0.784f, 0.5f, 0.216f, 0.028f)
    val cube = floatArrayOf(0.729f, 0.512f, 0.343f, 0.125f, 0.027f, 0.001f)
    for (i in into.indices) {
      assertEquals(smooth[i], FadeCurve.SMOOTH.alpha(1f - into[i]), 0.001f)
      assertEquals(cube[i], FadeCurve.EASE_IN.alpha(1f - into[i]), 0.001f)
    }
  }

  @Test fun inverseUndoesAlpha() {
    for (curve in FadeCurve.values()) {
      for (i in 0..100) {
        val t = i / 100f
        assertEquals("$curve $t", t, curve.inverse(curve.alpha(t)), 0.0005f)
      }
      assertEquals(0f, curve.inverse(-1f), 0.0001f)
      assertEquals(1f, curve.inverse(2f), 0.0001f)
    }
  }
}
