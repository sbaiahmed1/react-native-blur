package com.sbaiahmed1.reactnativeblur

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

/** A rect of a progressive blur, in view px. */
internal data class Strip(val left: Int, val top: Int, val right: Int, val bottom: Int)

/** The parts of a progressive blur each band shows in: where its mask is not clear and the stronger band above it is not opaque. */
internal object ProgressiveStrips {
  // Node px around a strip, so its scaled edge falls where the band is clear or covered.
  private const val PADDING = 2
  // The sigma past which the platform shrinks what it blurs, by a ratio that gives this sigma.
  private const val MAX_SIGMA = 4f
  // Node px a strip may grow to start and end on the shrunk px of the whole view.
  private const val SEARCH = 32
  // The view length from which strips are used, in reaches of the strongest blur.
  private const val MIN_REACHES = 3
  private const val OPAQUE = 0.9999f

  /** Whether strips save enough: a blur that reads most of the view for each strip is better drawn whole. */
  fun pays(strongest: Band, scale: Int, width: Int, height: Int): Boolean {
    val size = BackdropReduction.nodeSize(if (strongest.mask.x0 == strongest.mask.x1) height else width, scale)
    return size >= MIN_REACHES * ceil(strongest.sigma * 3f)
  }

  /** The strips of [band], drawn below the band under [stronger], for a node [scale] view px per px. */
  fun of(band: Band, stronger: MaskSpec?, scale: Int, width: Int, height: Int): List<Strip> {
    val mask = band.mask
    val stops = (mask.positions + (stronger?.positions ?: FloatArray(0)) + 0f + 1f).also { it.sort() }
    val spans = ArrayList<FloatArray>()
    for (i in 1 until stops.size) {
      val from = stops[i - 1]
      val to = stops[i]
      if (to <= from) continue
      val middle = (from + to) / 2f
      if (alphaAt(mask, middle) <= 0f || (stronger != null && alphaAt(stronger, middle) >= OPAQUE)) continue
      val last = spans.lastOrNull()
      if (last != null && last[1] == from) last[1] = to else spans.add(floatArrayOf(from, to))
    }
    return spans.mapNotNull { strip(band, it[0], it[1], scale, width, height) }
  }

  private fun alphaAt(mask: MaskSpec, t: Float): Float {
    val positions = mask.positions
    for (i in 1 until positions.size) {
      if (t > positions[i]) continue
      val length = positions[i] - positions[i - 1]
      if (length <= 0f) continue
      val part = ((t - positions[i - 1]) / length).coerceIn(0f, 1f)
      return mask.alphas[i - 1] + (mask.alphas[i] - mask.alphas[i - 1]) * part
    }
    return mask.alphas.last()
  }

  // The gradient keeps its end colors past both ends of its line, so a span at an end reaches the view's edge.
  private fun strip(band: Band, from: Float, to: Float, scale: Int, width: Int, height: Int): Strip? {
    val mask = band.mask
    val vertical = mask.x0 == mask.x1
    val start = if (vertical) mask.y0 else mask.x0
    val length = (if (vertical) mask.y1 else mask.x1) - start
    val viewSize = if (vertical) height else width
    val size = BackdropReduction.nodeSize(viewSize, scale)
    val direction = if (length < 0f) -1f else 1f
    val a = if (from <= 0f) -direction * Float.MAX_VALUE else start + length * from
    val b = if (to >= 1f) direction * Float.MAX_VALUE else start + length * to
    val low = floor(minOf(a, b) - PADDING).coerceIn(0f, size.toFloat()).toInt()
    val high = ceil(maxOf(a, b) + PADDING).coerceIn(0f, size.toFloat()).toInt()
    if (high <= low) return null
    val span = align(low, high, size, band.sigma)
    val first = span[0] * scale
    val last = minOf(span[1] * scale, viewSize)
    return if (vertical) Strip(0, first, width, last) else Strip(first, 0, last, height)
  }

  /**
   * [low] and [high] moved out to where a blur of [sigma] over a part of [size] px shrinks its input to the same px as one
   * over all of it. The input reaches 3 sigma past the part on both sides, and its px do not fall on whole px.
   */
  fun align(low: Int, high: Int, size: Int, sigma: Float): IntArray {
    if (sigma <= MAX_SIGMA) return intArrayOf(low, high)
    val ratio = MAX_SIGMA / sigma
    val count = floor(size * ratio).toInt().coerceAtLeast(1)
    val step = size.toFloat() / count
    val reach = ceil(sigma * 3f).toInt()
    val first = if (low <= reach) 0 else nearestWhole(floor((low - reach) / step).toInt(), -1, step) { true }
    val start = (first * step).roundToInt()
    val end = high + reach
    if (end >= size) return intArrayOf(if (first == 0) 0 else start + reach, size)
    val cells = nearestWhole(ceil((end - start) / step).toInt(), 1, step) { floor((it * step).roundToInt() * ratio).toInt() == it }
    val stop = start + (cells * step).roundToInt()
    return intArrayOf(if (first == 0) 0 else start + reach, if (stop >= size) size else stop - reach)
  }

  // The count of steps closest to a whole px, from [from] on in [direction].
  private inline fun nearestWhole(from: Int, direction: Int, step: Float, fits: (Int) -> Boolean): Int {
    var best = from
    var bestError = Float.MAX_VALUE
    for (i in 0..(SEARCH / step).toInt().coerceAtLeast(1)) {
      val count = from + i * direction
      if (count <= 0) return if (bestError < 0.05f) best else 0
      val error = abs(count * step - (count * step).roundToInt())
      if (error >= bestError - 0.01f || !fits(count)) continue
      best = count
      bestError = error
    }
    return best
  }
}
