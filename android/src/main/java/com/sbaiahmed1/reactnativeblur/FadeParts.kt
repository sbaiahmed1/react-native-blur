package com.sbaiahmed1.reactnativeblur

import kotlin.math.ceil
import kotlin.math.floor

/** A band of a progressive blur by fade position: where it starts to show, three between, and where it reaches [weight]. */
internal class BandRamp(val sigma: Float, val weight: Float, val stops: FloatArray)

/** The px one band shows of a host: a grid of [step] node px, from [column] and [row] on. */
internal class FadePart(val sigma: Float, val step: Float, val column: Int, val row: Int, val columns: Int, val rows: Int)

/** Splits a progressive blur into parts small enough that no blur is wider than [MAX_SIGMA] px. */
internal class FadeParts(val ramps: List<BandRamp>, val line: MaskSpec, val mode: Int, val inset: Float, val width: Int, val height: Int) {
  val isVertical = line.x0 == line.x1
  val parts: List<FadePart> = ramps.indices.map { part(it) }

  private fun part(k: Int): FadePart {
    val ramp = ramps[k]
    val sigma = minOf(ramp.sigma, MAX_SIGMA)
    val step = maxOf(1f, ramp.sigma / MAX_SIGMA)
    val vertical = isVertical
    val size = if (vertical) height else width
    val span = span(k, vertical, size)
    val count = blocks(size, step)
    val first = floor(span[0] / step).toInt().coerceIn(0, count - 1)
    val last = ceil(span[1] / step).toInt().coerceIn(first + 1, count)
    val across = blocks(if (vertical) width else height, step)
    return if (vertical) FadePart(sigma, step, 0, first, across, last - first) else FadePart(sigma, step, first, 0, last - first, across)
  }

  // The node px where a band shows and the stronger one above it does not hide it.
  private fun span(k: Int, vertical: Boolean, size: Int): FloatArray {
    if (mode != EDGE) return floatArrayOf(0f, size.toFloat())
    val from = ramps[k].stops.first()
    val hidden = k > 0 && ramps[k - 1].weight >= OPAQUE
    val to = if (hidden) ramps[k - 1].stops.last() else 1f
    val start = if (vertical) line.y0 else line.x0
    val length = (if (vertical) line.y1 else line.x1) - start
    val forward = length >= 0f
    val a = if (from <= 0f) (if (forward) 0f else size.toFloat()) else start + length * from
    val b = if (to >= 1f) (if (forward) size.toFloat() else 0f) else start + length * to
    return floatArrayOf((minOf(a, b) - MARGIN).coerceIn(0f, size.toFloat()), (maxOf(a, b) + MARGIN).coerceIn(0f, size.toFloat()))
  }

  companion object {
    /** The widest blur the platform draws without shrinking the texture first. */
    const val MAX_SIGMA = 4f

    const val EDGE = 0
    const val CENTER = 1
    const val EDGES = 2
    private const val MARGIN = 2f
    private const val OPAQUE = 0.9999f

    fun blocks(size: Int, step: Float): Int = ceil(size / step - 0.001f).toInt().coerceAtLeast(1)

    fun modeOf(direction: String): Int = when (direction) {
      "center" -> CENTER
      "edges" -> EDGES
      else -> EDGE
    }
  }
}
