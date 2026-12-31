package com.sbaiahmed1.reactnativeblur

/** Tells a draw that comes after a pause from one of a running animation, which asks for the next frame while it draws. */
internal class DrawGap {
  private var endedAt = NEVER

  /** Called when the views have drawn. */
  fun onDrawn(nowMs: Long) {
    endedAt = nowMs
  }

  /** Whether a frame of [frameMs] ms passed without a draw before [nowMs]. */
  fun isAfterPause(nowMs: Long, frameMs: Float): Boolean = endedAt != NEVER && nowMs - endedAt > frameMs * FRAMES

  private companion object {
    const val NEVER = -1L

    // The next frame of an animation starts within one frame of the last draw, and half a frame more is for a late one.
    const val FRAMES = 1.5f
  }
}
