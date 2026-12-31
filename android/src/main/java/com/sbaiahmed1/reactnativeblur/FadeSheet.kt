package com.sbaiahmed1.reactnativeblur

import kotlin.math.ceil

/** Bands by their order in the shader, and per slot the right and bottom of the band's place with its padding. */
internal class FadeSlots(val bands: IntArray, val ends: IntArray)

/**
 * Where a sheet holds the bands of several progressive blurs. Every host has a column, and a band is at the same place in each.
 * Bands blurred by the same amount are in the same rows, and share a row when they fit side by side.
 *
 * The px of the strongest bands are too large to average from the capture at once. They are made from [BASE], each whole host
 * [BASE_STEP] times smaller, which takes the place of their rows in the sheet before them.
 */
internal class FadeSheet {
  /** The blur widths, narrowest first. The shader looks for a band in slot order, so the one with the most px comes first. */
  var sigmas = emptyList<Float>()
    private set

  /** The first row of each blur width, and the end of the last one. */
  var tops = IntArray(0)
    private set

  /** The bands made from the capture, with [BASE] last when there is one. */
  var direct = FadeSlots(IntArray(0), IntArray(0))
    private set

  /** The bands made from [BASE]. Their rows start at [baseTop]. */
  var reduced = FadeSlots(IntArray(0), IntArray(0))
    private set

  /** Per band from the strongest, the left and top of its first px in a column. */
  var origins = IntArray(0)
    private set
  var columnWidth = 0
    private set

  /** Where the rows of the reduced bands, and before them those of [BASE], start. */
  var baseTop = 0
    private set
  var baseHeight = 0
    private set

  val height: Int
    get() = tops.lastOrNull() ?: 0

  /** The places that draw the capture when every blur has a node of its own: each blur, and once more through [BASE]. */
  val captures: Int
    get() = sigmas.size + sigmas.indices.count { tops[it + 1] > baseTop }

  /** Whether a texture holds the sheet of [hosts] hosts. */
  fun fits(hosts: Int): Boolean = columnWidth * hosts <= SheetLayout.MAX_SIZE && maxOf(height, baseTop + baseHeight) <= MAX_ROWS

  /** Places the bands of [hosts], which all have the same blur widths. */
  fun place(hosts: List<FadeParts>) {
    val bands = hosts[0].parts
    val columns = IntArray(bands.size) { band -> hosts.maxOf { it.parts[band].columns } }
    val rows = IntArray(bands.size) { band -> hosts.maxOf { it.parts[band].rows } }
    val strong = bands.indices.filter { bands[it].step > BASE_STEP }
    sigmas = bands.map { it.sigma }.distinct().sorted()
    val baseWidth = hosts.maxOf { FadeParts.blocks(it.width, BASE_STEP) } + BASE_PADDING * 2
    columnWidth = maxOf(bands.indices.maxOf { columns[it] + padding(bands[it].sigma) * 2 }, if (strong.isEmpty()) 0 else baseWidth)
    val newOrigins = IntArray(bands.size * 2)
    val newTops = IntArray(sigmas.size + 1)
    var top = 0

    fun shelves(members: List<Int>, order: ArrayList<Int>, ends: ArrayList<Int>, from: Int) {
      val rest = members.sortedByDescending { rows[it] }.toMutableList()
      while (rest.isNotEmpty()) {
        var left = 0
        val padding = padding(bands[rest[0]].sigma)
        val bottom = top + rows[rest[0]] + padding * 2
        val taken = rest.filter { band ->
          val right = left + columns[band] + padding * 2
          if (right > columnWidth) return@filter false
          order.add(band)
          newOrigins[band * 2] = left + padding
          newOrigins[band * 2 + 1] = top + padding
          ends.add(right)
          ends.add(bottom - from)
          left = right
          true
        }
        rest.removeAll(taken)
        top = bottom
      }
    }

    val order = ArrayList<Int>(bands.size + 1)
    val ends = ArrayList<Int>(bands.size * 2 + 2)
    sigmas.forEachIndexed { group, sigma ->
      newTops[group] = top
      shelves(bands.indices.filter { bands[it].sigma == sigma && it !in strong }, order, ends, 0)
    }
    baseTop = top
    baseHeight = if (strong.isEmpty()) 0 else hosts.maxOf { FadeParts.blocks(it.height, BASE_STEP) } + BASE_PADDING * 2
    if (strong.isNotEmpty()) {
      order.add(BASE)
      ends.add(baseWidth)
      ends.add(baseTop + baseHeight)
    }
    direct = FadeSlots(order.toIntArray(), ends.toIntArray())
    order.clear()
    ends.clear()
    shelves(strong, order, ends, baseTop)
    reduced = FadeSlots(order.toIntArray(), ends.toIntArray())
    newTops[sigmas.size] = top
    tops = newTops
    if (!newOrigins.contentEquals(origins)) origins = newOrigins
  }

  companion object {
    /** The slot of the whole hosts the strongest bands are made from. */
    const val BASE = -1

    /** Node px per px of [BASE], the most 16 samples of the capture average exactly. */
    const val BASE_STEP = 4f

    // The sheet is allocated in steps of 64 px.
    private const val MAX_ROWS = SheetLayout.MAX_SIZE - 64

    /** Px of repeated edge around a host in [BASE]. */
    const val BASE_PADDING = 4

    /** The reach of a blur of [sigma], and one px more that a part mixes in at its edge when it is scaled up. */
    fun padding(sigma: Float): Int = ceil(sigma * 3f).toInt() + 1
  }
}
