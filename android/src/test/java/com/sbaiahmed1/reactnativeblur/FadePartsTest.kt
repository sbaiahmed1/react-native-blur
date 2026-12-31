package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FadePartsTest {
  private fun fade(
    direction: String = "bottomToTop", offset: Float = 0f, width: Int = 500, height: Int = 300, amount: Float = 40f,
    curve: FadeCurve = FadeCurve.EASE_IN
  ): FadeParts {
    val line = ProgressiveMask.spec(direction, offset, width * 2f, height * 2f)
    val mode = FadeParts.modeOf(direction)
    return FadeParts(
      ProgressiveBands.ramps(amount, mode == FadeParts.EDGE && offset >= 1f, 2, 2.625f, curve),
      line.copy(x0 = line.x0 / 2, y0 = line.y0 / 2, x1 = line.x1 / 2, y1 = line.y1 / 2), mode, 0f, width, height
    )
  }

  @Test
  fun rampsMatchTheBandsDrawnOneByOne() {
    for (curve in FadeCurve.entries) for (amount in listOf(3f, 10f, 40f, 100f)) {
      val bands = ProgressiveBands.bands(amount, "bottomToTop", 0f, 1000f, 600f, 2, 2.625f, curve)
      val ramps = ProgressiveBands.ramps(amount, false, 2, 2.625f, curve)
      assertEquals(bands.size, ramps.size)
      bands.zip(ramps).forEach { (band, ramp) ->
        assertEquals(band.sigma, ramp.sigma, 0f)
        assertEquals(band.mask.positions[1], ramp.stops.first(), 1e-6f)
        assertEquals(band.mask.positions[band.mask.positions.size - 2], ramp.stops.last(), 1e-6f)
        assertEquals(band.mask.alphas.last(), ramp.weight, 0f)
      }
    }
  }

  @Test
  fun noPartNeedsABlurThePlatformWouldShrink() {
    for (part in fade().parts) assertTrue(part.sigma <= FadeParts.MAX_SIGMA)
    fade().let { f -> f.parts.zip(f.ramps).forEach { (part, ramp) -> assertEquals(ramp.sigma, part.sigma * part.step, 1e-3f) } }
  }

  @Test
  fun partsStayInsideTheHostAndCoverTheStrongEnd() {
    for (direction in listOf("bottomToTop", "topToBottom", "leftToRight", "rightToLeft", "center", "edges")) {
      for (offset in listOf(0f, 0.3f, 1f)) for (size in listOf(1 to 1, 37 to 501, 500 to 300)) {
        val fade = fade(direction, offset, size.first, size.second)
        for (part in fade.parts) {
          assertTrue(part.columns > 0 && part.rows > 0)
          assertTrue(part.column >= 0 && part.column + part.columns <= FadeParts.blocks(size.first, part.step))
          assertTrue(part.row >= 0 && part.row + part.rows <= FadeParts.blocks(size.second, part.step))
        }
      }
    }
    val strongest = fade("bottomToTop").parts[0]
    assertEquals(FadeParts.blocks(300, strongest.step), strongest.row + strongest.rows)
    assertEquals(0, fade("topToBottom").parts[0].row)
  }

  @Test
  fun aSolidFadeIsOnePartOverTheWholeHost() {
    val fade = fade(offset = 1f)
    assertEquals(1, fade.parts.size)
    assertEquals(0, fade.parts[0].row)
    assertEquals(FadeParts.blocks(300, fade.parts[0].step), fade.parts[0].rows)
  }

  @Test
  fun sheetPlacesDoNotOverlapAndTheShaderFindsEachOne() {
    val hosts = listOf(fade(), fade("topToBottom", height = 211), fade("leftToRight", width = 333))
    val sheet = FadeSheet().also { it.place(hosts) }
    val bands = hosts[0].parts
    assertEquals(bands.indices.toList(), (sheet.direct.bands.filter { it != FadeSheet.BASE } + sheet.reduced.bands.toList()).sorted())
    for (band in sheet.reduced.bands) assertTrue(bands[band].step > FadeSheet.BASE_STEP)
    for (host in hosts) host.parts.forEachIndexed { band, part ->
      val padding = FadeSheet.padding(part.sigma)
      val left = sheet.origins[band * 2] - padding
      val top = sheet.origins[band * 2 + 1] - padding
      assertTrue(left >= 0 && left + part.columns + padding * 2 <= sheet.columnWidth)
      assertTrue(top + part.rows + padding * 2 <= sheet.height)
      for (x in listOf(left, left + part.columns + padding * 2 - 1)) for (y in listOf(top, top + part.rows + padding * 2 - 1)) {
        val isReduced = band in sheet.reduced.bands
        val slots = if (isReduced) sheet.reduced else sheet.direct
        val row = if (isReduced) y - sheet.baseTop else y
        val slot = slots.bands.indices.first { x < slots.ends[it * 2] && row < slots.ends[it * 2 + 1] }
        assertEquals(band, slots.bands[slot])
      }
    }
  }

  @Test
  fun sheetKeepsEachBlurWidthInItsOwnRows() {
    val fade = fade()
    val sheet = FadeSheet().also { it.place(listOf(fade)) }
    assertEquals(sheet.sigmas.sorted(), sheet.sigmas)
    fade.parts.forEachIndexed { band, part ->
      val group = sheet.sigmas.indexOf(part.sigma)
      val top = sheet.origins[band * 2 + 1]
      assertTrue(top >= sheet.tops[group] && top + part.rows <= sheet.tops[group + 1])
    }
  }

  @Test
  fun sheetKeepsItsOriginsWhileNothingMoves() {
    val sheet = FadeSheet().also { it.place(listOf(fade())) }
    val origins = sheet.origins
    sheet.place(listOf(fade(), fade()))
    assertTrue(origins === sheet.origins)
  }

  @Test
  fun aWeakFadeNeedsNoSmallerCopyOfItsHosts() {
    val sheet = FadeSheet().also { it.place(listOf(fade(amount = 3f))) }
    assertEquals(sheet.sigmas.size, sheet.captures)
    assertEquals(0, sheet.baseHeight)
    assertEquals(0, sheet.reduced.bands.size)
    assertEquals(sheet.height, sheet.baseTop)
  }

  @Test
  fun aPartHoldsEveryPxWhereItsBandShows() {
    for (direction in listOf("bottomToTop", "topToBottom", "leftToRight", "rightToLeft", "center", "edges")) {
      for (offset in listOf(0f, 0.3f, 0.7f, 1f)) for (amount in listOf(3f, 40f, 100f)) for (curve in FadeCurve.entries) {
        val fade = fade(direction, offset, 211, 307, amount, curve)
        val start = if (fade.isVertical) fade.line.y0 else fade.line.x0
        val length = (if (fade.isVertical) fade.line.y1 else fade.line.x1) - start
        for (px in 0 until if (fade.isVertical) 307 else 211) {
          val t = ((px + 0.5f - start) / length).coerceIn(0f, 1f)
          for ((band, part) in fade.parts.withIndex()) {
            val ramp = fade.ramps[band]
            val stronger = fade.ramps.getOrNull(band - 1)
            val hidden = fade.mode == FadeParts.EDGE && stronger != null && stronger.weight >= 1f && t >= stronger.stops.last()
            if (fade.mode == FadeParts.EDGE && (t <= ramp.stops.first() && ramp.stops.first() > 0f || hidden)) continue
            val first = if (fade.isVertical) part.row else part.column
            val count = if (fade.isVertical) part.rows else part.columns
            assertTrue("$direction $offset $amount band $band px $px", px >= first * part.step - 1e-3f && px + 1 <= (first + count) * part.step + 1e-2f)
          }
        }
      }
    }
  }

  @Test
  fun aFadeOverTheWholeScreenOnlyFitsWhenItsBandsAreShort() {
    fun fits(direction: String) = FadeSheet().also { it.place(listOf(fade(direction, width = 720, height = 1600))) }.fits(1)
    assertTrue(fits("bottomToTop"))
    assertFalse(fits("center"))
  }
}
