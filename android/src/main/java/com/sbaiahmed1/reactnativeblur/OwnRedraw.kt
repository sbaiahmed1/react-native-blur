package com.sbaiahmed1.reactnativeblur

/** Tells the pass that only follows from a host invalidated during a draw, which has nothing new to show. */
internal class OwnRedraw {
  private var askedAt = NEVER

  /** Whether the current pass is skipped. */
  var skips = false
    private set

  /** Whether a pass at [nowMs] of a window that is [dirty] or not only follows from an own invalidation. */
  fun isOnlyCause(dirty: Boolean, nowMs: Long): Boolean = !dirty && askedAt != NEVER && nowMs - askedAt < EXPIRES_MS

  fun beginPass(dirty: Boolean, nowMs: Long) {
    skips = isOnlyCause(dirty, nowMs)
  }

  /** Called when the views draw. [asksAgain] tells whether a host was invalidated for this draw. */
  fun onDraw(asksAgain: Boolean, nowMs: Long) {
    // A pass that something else made dirty after it began has to be followed by a full one, for the windows above.
    askedAt = if (asksAgain && !skips) nowMs else NEVER
    skips = false
  }

  private companion object {
    const val NEVER = -1L

    // A hidden window never runs the pass it was asked for, and its next one has to record.
    const val EXPIRES_MS = 250L
  }
}
