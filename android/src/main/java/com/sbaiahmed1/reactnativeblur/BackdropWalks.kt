package com.sbaiahmed1.reactnativeblur

/** How often the renderer walks what is behind a host each time something draws the host. */
internal class BackdropWalks {
  private val walksOf = HashMap<Int, Int>()

  operator fun get(host: Int): Int = walksOf[host] ?: 1

  operator fun set(host: Int, walks: Int) {
    // Past the limit every host above draws its capture once, so the exact number no longer matters.
    walksOf[host] = minOf(walks, MAX_WALKS + 1)
  }

  /** The walks of all [hosts] together. */
  fun sum(hosts: Collection<Int>): Int = hosts.sumOf { this[it] }

  fun forget(host: Int) {
    walksOf.remove(host)
  }

  companion object {
    /** The most walks a host that draws its capture in several places may take. */
    const val MAX_WALKS = 40

    // With fewer walks the copy costs the main thread more than it saves the renderer.
    private const val MIN_COPY_WALKS = 8

    /** How often a window is drawn for [walks] in all, when one drawing of it takes [perDraw] with the blurs in it. */
    fun windowDraws(walks: Int, perDraw: Int): Int = walks / perDraw

    /** Whether a window walked [walks] times a frame is worth a copy without its far list rows. */
    fun payForCopy(walks: Int): Boolean = walks >= MIN_COPY_WALKS

    /** Whether a capture that takes [walks] can be drawn in [places] places. */
    fun fits(walks: Int, places: Int): Boolean = walks.toLong() * places <= MAX_WALKS
  }
}
