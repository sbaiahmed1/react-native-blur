package com.sbaiahmed1.reactnativeblur

/** Tells when the same views have been in place long enough that no screen transition still draws a view that was removed. */
internal class StillViews {
  private var seen = 0
  private var since = NEVER

  /** Called on every frame with a hash of the views. */
  fun areStill(views: Int, nowMs: Long): Boolean {
    if (since == NEVER || views != seen) {
      seen = views
      since = nowMs
    }
    return nowMs - since >= SETTLE_MS
  }

  companion object {
    private const val NEVER = -1L

    /** Longer than the screen transitions of Android and react-native-screens. */
    const val SETTLE_MS = 1000L
  }
}
