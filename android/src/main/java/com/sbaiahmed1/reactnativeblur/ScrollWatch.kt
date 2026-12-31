package com.sbaiahmed1.reactnativeblur

/** What a ScrollView draws besides its content, worked out from how it moved, since no API tells either. */
internal class ScrollWatch {
  enum class Bars { HIDDEN, SHOWN, UNKNOWN }

  /** False once the list cannot be drawn with an overscroll stretch this frame. */
  var mayStretch = true
    private set

  /** What the list was about to do before the views drew. */
  var wasClean = false
  var wasFlung = true

  // Whether the window behind already drew since the last update.
  private var drew = false
  private var movedAt = NEVER

  private var started = false
  private var scroll = 0
  private var held = false
  private var stretchedAt = 0L
  private var updatedAt = 0L
  private var cleanSince = NEVER
  private var awakeSince = NEVER

  /** Called before each draw of the window behind, which can draw more than once between two updates. */
  fun beforeDraw(clean: Boolean, flung: Boolean) {
    wasClean = clean && (!drew || wasClean)
    wasFlung = flung || (drew && wasFlung)
    drew = true
  }

  /** Called once the window behind is read. One that did not draw since the last time asked for nothing. */
  fun beginRead() {
    if (!drew) wasClean = true
    drew = false
  }

  /** Whether the list already has a new [scroll] that it has not drawn, since a scroll asks for a draw one frame late. */
  fun isAhead(now: Long, scroll: Int): Boolean {
    if (!started || !wasClean || scroll == this.scroll) {
      movedAt = NEVER
      return false
    }
    if (movedAt == NEVER) movedAt = now
    return now - movedAt < AHEAD_MS
  }

  /** Called on every frame with the scroll it draws. A [clean] list asked for no draw, and [touched] means a finger may be on it. */
  fun update(now: Long, clean: Boolean, scroll: Int, atEdge: Boolean, touched: Boolean, flung: Boolean) {
    if (started && scroll != this.scroll) awakeSince = updatedAt
    if (!clean) cleanSince = NEVER else if (cleanSince == NEVER) cleanSince = now
    if (clean) {
      held = false
      stretchedAt = NEVER
    } else if (!started || (atEdge && (touched || flung))) {
      // A stretch starts at an edge only, from a pull or from a fling that ran into it.
      held = touched
      stretchedAt = now
    } else if (held) {
      held = touched
      stretchedAt = now
    }
    mayStretch = stretchedAt != NEVER && now - stretchedAt < STRETCH_MS
    started = true
    this.scroll = scroll
    updatedAt = now
  }

  /** The scrollbars at the last update, for a list that [fades] them [fadeDelay] ms after it moved or never does. */
  fun bars(fadeDelay: Int, fades: Boolean): Bars = when {
    !fades -> Bars.SHOWN
    awakeSince != NEVER && updatedAt - awakeSince < fadeDelay -> Bars.SHOWN
    cleanSince != NEVER && updatedAt - cleanSince >= maxOf(BARS_MS, fadeDelay * FIRST_DELAYS) -> Bars.HIDDEN
    else -> Bars.UNKNOWN
  }

  companion object {
    private const val NEVER = -1L

    // Android waits this many fade delays before it hides the scrollbars of a view that just appeared.
    private const val FIRST_DELAYS = 4L

    // Longer than a scroll takes to ask for its draw.
    private const val AHEAD_MS = 100L

    /** Longer than the spring that ends a stretch takes. */
    const val STRETCH_MS = 1500L

    /** Longer than scrollbars with the default fade delay stay on screen without asking to be drawn again. */
    const val BARS_MS = 2000L
  }
}
