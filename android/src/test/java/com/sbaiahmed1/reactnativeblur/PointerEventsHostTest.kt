package com.sbaiahmed1.reactnativeblur

import com.facebook.react.uimanager.PointerEvents
import org.junit.Assert.assertEquals
import org.junit.Test

class PointerEventsHostTest {
  private class Host(override var pointerEvents: PointerEvents) : PointerEventsHost

  @Test
  fun gatesNativeTouchesLikeAReactView() {
    // Each mode maps to (keeps touches from its children, takes touches itself).
    val expected = mapOf(
      PointerEvents.AUTO to (false to true),
      PointerEvents.BOX_NONE to (false to false),
      PointerEvents.NONE to (true to false),
      PointerEvents.BOX_ONLY to (true to true),
    )
    for ((mode, gates) in expected) {
      val host = Host(mode)
      assertEquals("keeps touches from children with $mode", gates.first, host.keepsTouchesFromChildren())
      assertEquals("takes touches with $mode", gates.second, host.takesTouches())
    }
  }
}
