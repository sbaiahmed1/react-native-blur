package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TurnedFaceTest {
  private fun matrix(scaleX: Float, skewX: Float, skewY: Float, scaleY: Float) =
    floatArrayOf(scaleX, skewX, 12f, skewY, scaleY, 34f, 0f, 0f, 1f)

  @Test fun aMovedAndScaledViewIsNotTurned() = assertFalse(TurnedFace.turns(matrix(0.7f, 0f, 0f, 1.3f)))

  @Test fun aRotatedViewIsTurned() = assertTrue(TurnedFace.turns(matrix(0.999f, 0.035f, -0.035f, 0.999f)))

  @Test fun aViewSkewedAlongOneAxisIsTurned() = assertTrue(TurnedFace.turns(matrix(1f, 0.2f, 0f, 1f)))
}
