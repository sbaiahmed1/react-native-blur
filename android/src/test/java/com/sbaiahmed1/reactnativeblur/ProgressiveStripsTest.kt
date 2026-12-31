package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ProgressiveStripsTest {
  private val width = 1080
  private val height = 2400

  private fun bands(direction: String, offset: Float, amount: Float = 20f): List<Band> =
    ProgressiveBands.bands(amount, direction, offset, width.toFloat(), height.toFloat(), 2, 2.625f)

  private fun alpha(mask: MaskSpec, x: Float, y: Float): Float {
    val vertical = mask.x0 == mask.x1
    val start = if (vertical) mask.y0 else mask.x0
    val end = if (vertical) mask.y1 else mask.x1
    val t = (((if (vertical) y else x) / 2f - start) / (end - start)).coerceIn(0f, 1f)
    for (i in 1 until mask.positions.size) {
      val length = mask.positions[i] - mask.positions[i - 1]
      if (t > mask.positions[i] || length <= 0f) continue
      return mask.alphas[i - 1] + (mask.alphas[i] - mask.alphas[i - 1]) * (t - mask.positions[i - 1]) / length
    }
    return mask.alphas.last()
  }

  @Test
  fun `every px where a band shows is in one of its strips`() {
    for (direction in listOf("topToBottom", "bottomToTop", "leftToRight", "rightToLeft", "center", "edges")) {
      for (offset in listOf(0f, 0.2f, 0.7f, 1f)) for (amount in listOf(1f, 20f, 100f)) {
        val bands = bands(direction, offset, amount)
        for (k in bands.indices) {
          val stronger = bands.getOrNull(k - 1)?.mask
          val strips = ProgressiveStrips.of(bands[k], stronger, 2, width, height)
          val vertical = bands[k].mask.x0 == bands[k].mask.x1
          for (px in 0 until if (vertical) height else width) for (across in listOf(0.5f, (if (vertical) width else height) - 0.5f)) {
            val x = if (vertical) across else px + 0.5f
            val y = if (vertical) px + 0.5f else across
            val shows = alpha(bands[k].mask, x, y) > 0f && (stronger == null || alpha(stronger, x, y) < 0.9999f)
            val inside = strips.any { x >= it.left && x < it.right && y >= it.top && y < it.bottom }
            assertTrue("$direction $offset $amount band $k at $x,$y", !shows || inside)
          }
        }
      }
    }
  }

  @Test
  fun `the bands of a full ramp cover less than three times the view together`() {
    val bands = bands("topToBottom", 0f)
    val area = bands.indices.sumOf { k ->
      ProgressiveStrips.of(bands[k], bands.getOrNull(k - 1)?.mask, 2, width, height).sumOf { (it.right - it.left).toLong() * (it.bottom - it.top) }
    }
    assertTrue("$area", area < 3L * width * height)
  }

  @Test
  fun `a bar shorter than its blur reaches is drawn whole`() {
    val screen = bands("topToBottom", 0f)[0]
    assertTrue(ProgressiveStrips.pays(screen, 2, width, height))
    assertTrue(!ProgressiveStrips.pays(screen, 2, width, 300))
  }

  @Test
  fun `a band faded on both sides gets two strips`() {
    val bands = bands("center", 0.1f)
    assertEquals(2, ProgressiveStrips.of(bands[1], bands[0].mask, 2, width, height).size)
  }

  @Test
  fun `a strip shrinks to the same px as the whole view`() {
    for (sigma in listOf(5f, 6.5625f, 13.125f, 52.5f, 126f)) for (low in 100..1100 step 37) {
      val size = 1200
      val high = minOf(low + 200, size)
      val span = ProgressiveStrips.align(low, high, size, sigma)
      assertTrue("$sigma $low", span[0] <= low && span[1] >= high)
      val reach = kotlin.math.ceil(sigma * 3f).toInt()
      val from = maxOf(span[0] - reach, 0)
      val to = minOf(span[1] + reach, size)
      val ratio = 4f / sigma
      val step = size.toFloat() / kotlin.math.floor(size * ratio)
      val cells = kotlin.math.floor((to - from) * ratio)
      assertEquals("$sigma $low", Math.round(from / step).toFloat(), from / step, 0.5f / step + 0.001f)
      assertEquals("$sigma $low", step, (to - from) / cells, step * 0.02f)
    }
  }
}
