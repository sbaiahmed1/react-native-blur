package com.sbaiahmed1.reactnativeblur

import android.graphics.BlendMode
import android.graphics.Rect
import android.graphics.RecordingCanvas
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.os.Build
import android.util.Log
import android.view.View
import androidx.annotation.RequiresApi

/**
 * One capture behind several progressive blurs, and one sheet that holds what each of their bands shows, blurred once per blur width.
 * A host draws only its own column of the sheet, once: the renderer walks everything below a node again for each place that draws it.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class SharedFade {
  private class Place(val fade: FadeParts, val left: Int, val top: Int, val seen: Rect)

  private val capture = layer("RNFadeCapture").also { it.setClipToBounds(false) }
  private val parts = layer("RNFadeParts")
  private val base = layer("RNFadeBase").also { it.setClipToBounds(false) }
  private val sheet = layer("RNFadeSheet")
  private val blurs = ArrayList<RenderNode>()
  private var blurSigmas = emptyList<Float>()
  private var joinedBlurs: RenderEffect? = null
  private var joinedTops = IntArray(0)
  private val places = ArrayList<Place>()
  private val bounds = Rect()
  private val baseSeen = Rect()
  private val layout = FadeSheet()
  // The hosts the layout was made for.
  private var placed = emptyList<FadeParts>()
  private val direct = GatherUniforms()
  private val reduced = GatherUniforms()
  private var hostArea = 0L
  private var look: Any? = null
  private var height = 0

  /** How often the renderer walks what is behind the hosts each time one of them draws. */
  var walks = 1
    private set

  /** The left and top of each band's first px in a host's column, by band from the strongest. */
  val origins: IntArray
    get() = layout.origins

  fun clear() {
    places.clear()
    bounds.setEmpty()
    hostArea = 0L
  }

  /** Adds a host at [left], [top] in root px, of which [seen] is on screen, and returns its index, or -1 when it does not fit this pass. */
  fun add(fade: FadeParts, left: Int, top: Int, seen: Rect, hostLook: Any): Int {
    val isFirst = places.isEmpty()
    if (!isFirst && (hostLook != look || places.size == MAX_HOSTS || fade.parts.size != places[0].fade.parts.size)) return -1
    val right = left + fade.width * SCALE
    val bottom = top + fade.height * SCALE
    val spanX = maxOf(bounds.right, right) - minOf(bounds.left, left)
    val spanY = maxOf(bounds.bottom, bottom) - minOf(bounds.top, top)
    if (!isFirst && (spanX > SheetLayout.MAX_SIZE || spanY > SheetLayout.MAX_SIZE)) return -1
    val area = hostArea + (right - left).toLong() * (bottom - top)
    if (!isFirst && !GlassGroups.isDense(spanX, spanY, area)) return -1
    places.add(Place(fade, left, top, seen))
    if (!isKnownStart()) {
      place()
      if (!layout.fits(places.size)) {
        places.removeAt(places.size - 1)
        if (!isFirst) place()
        return -1
      }
    }
    look = hostLook
    hostArea = area
    if (isFirst) bounds.set(left, top, right, bottom) else bounds.union(left, top, right, bottom)
    return places.size - 1
  }

  // Hosts that fit together last time fit again, also the first few of them.
  private fun isKnownStart(): Boolean =
    places.size <= placed.size && places.indices.all { places[it].fade === placed[it] }

  private fun place() {
    placed = places.map { it.fade }
    layout.place(placed)
  }

  /** Records the passes. [drawBehind] draws in root px what every host shows, and returns the walks one drawing of it takes. */
  fun record(shader: GatherFadeShader, rows: RowsShader, drawBehind: (RecordingCanvas) -> Int) {
    if (placed.size != places.size) place()
    var behind = 1
    capture.record(snapUp(bounds.width()), snapUp(bounds.height())) {
      it.translate(-bounds.left.toFloat(), -bounds.top.toFloat())
      behind = drawBehind(it)
    }
    if (layout.sigmas != blurSigmas) setBlurs()
    val tops = layout.tops
    height = snapUp(layout.height)
    val sheetWidth = snapUp(layout.columnWidth * places.size)
    fillUniforms()
    // Each place that draws the capture multiplies with those of the blurs below.
    val captures = layout.captures
    walks = if (BackdropWalks.fits(behind, captures)) behind * captures else behind
    if (!BackdropWalks.fits(behind, captures)) {
      recordOnce(shader, rows, sheetWidth)
      return
    }
    parts.setRenderEffect(null)
    capture.setRenderEffect(shader.effect(layout.columnWidth, direct))
    parts.record(sheetWidth, snapUp(layout.baseTop + layout.baseHeight)) { it.drawRenderNode(capture) }
    if (layout.baseHeight > 0) {
      base.setRenderEffect(shader.effect(layout.columnWidth, reduced))
      base.record(sheetWidth, layout.baseHeight) {
        it.translate(0f, -layout.baseTop.toFloat())
        it.drawRenderNode(parts)
      }
    }
    for (group in layout.sigmas.indices) {
      val bottom = tops[group + 1]
      blurs[group].record(sheetWidth, bottom - tops[group]) {
        it.translate(0f, -tops[group].toFloat())
        val save = it.save()
        it.clipRect(0, tops[group], sheetWidth, minOf(bottom, layout.baseTop))
        it.drawRenderNode(parts)
        it.restoreToCount(save)
        if (bottom <= layout.baseTop) return@record
        it.clipRect(0, layout.baseTop, sheetWidth, bottom)
        it.translate(0f, layout.baseTop.toFloat())
        it.drawRenderNode(base)
      }
    }
    sheet.record(sheetWidth, height) {
      for (group in layout.sigmas.indices) {
        val save = it.save()
        it.translate(0f, tops[group].toFloat())
        it.clipRect(0, 0, sheetWidth, tops[group + 1] - tops[group])
        it.drawRenderNode(blurs[group])
        it.restoreToCount(save)
      }
    }
  }

  // Every blur runs over the whole sheet here, which costs more px than one node per blur.
  private fun recordOnce(shader: GatherFadeShader, rows: RowsShader, sheetWidth: Int) {
    base.discardDisplayList()
    blurs.forEach { it.discardDisplayList() }
    var gather = shader.effect(layout.columnWidth, direct)
    if (layout.baseHeight > 0) gather = RenderEffect.createChainEffect(shader.effect(layout.columnWidth, reduced, layout.baseTop), gather)
    capture.setRenderEffect(gather)
    parts.setRenderEffect(joinedBlurs(rows))
    parts.record(sheetWidth, maxOf(height, snapUp(layout.baseTop + layout.baseHeight))) { it.drawRenderNode(capture) }
    sheet.record(sheetWidth, height) { it.drawRenderNode(parts) }
  }

  private fun joinedBlurs(rows: RowsShader): RenderEffect {
    joinedBlurs?.let { if (joinedTops.contentEquals(layout.tops)) return it }
    var joined: RenderEffect? = null
    layout.sigmas.forEachIndexed { group, sigma ->
      val blur = RenderEffect.createChainEffect(rows.effect(layout.tops[group], layout.tops[group + 1]), gpuBlurEffect(BlurRadius.effectRadius(sigma)))
      joined = joined?.let { RenderEffect.createBlendModeEffect(it, blur, BlendMode.SRC_OVER) } ?: blur
    }
    joinedTops = layout.tops
    return joined!!.also { joinedBlurs = it }
  }

  private fun fillUniforms() {
    direct.clear()
    reduced.clear()
    direct.setSlots(layout.direct, layout, places[0].fade.parts, 0, SCALE.toFloat())
    reduced.setSlots(layout.reduced, layout, places[0].fade.parts, layout.baseTop, 1f / FadeSheet.BASE_STEP)
    places.forEachIndexed { index, place ->
      val fade = place.fade
      direct.setHost(index, fade, layout.direct, place.left - bounds.left, place.top - bounds.top, place.seen)
      // Past a host its edge px repeat in the base too, so the last of them stand for all beyond.
      val reach = FadeSheet.BASE_PADDING
      baseSeen.set(-reach, -reach, FadeParts.blocks(fade.width, FadeSheet.BASE_STEP) + reach, FadeParts.blocks(fade.height, FadeSheet.BASE_STEP) + reach)
      reduced.setHost(index, fade, layout.reduced, layout.columnWidth * index + reach, reach, baseSeen)
    }
  }

  /** The size of the node [draw] fills. */
  fun columnWidth(): Int = layout.columnWidth

  fun columnHeight(): Int = height

  /** Draws the column of the host at [index], with its bands at [origins]. */
  fun draw(canvas: RecordingCanvas, index: Int) {
    canvas.translate(-(layout.columnWidth * index).toFloat(), 0f)
    canvas.drawRenderNode(sheet)
  }

  fun discard() {
    capture.discardDisplayList()
    parts.discardDisplayList()
    base.discardDisplayList()
    sheet.discardDisplayList()
    blurs.forEach { it.discardDisplayList() }
  }

  private fun setBlurs() {
    joinedBlurs = null
    blurSigmas = layout.sigmas
    while (blurs.size > layout.sigmas.size) blurs.removeAt(blurs.size - 1).discardDisplayList()
    while (blurs.size < layout.sigmas.size) blurs.add(layer("RNFadeBlur"))
    layout.sigmas.forEachIndexed { group, sigma -> blurs[group].setRenderEffect(gpuBlurEffect(BlurRadius.effectRadius(sigma))) }
  }

  private fun layer(name: String) = RenderNode(name).also { it.setUseCompositingLayer(true, null) }

  // hwui allocates layers in steps of 64 px, and a size that changes on every frame allocates again.
  private fun snapUp(size: Int): Int = (size + SNAP - 1) / SNAP * SNAP

  private inline fun RenderNode.record(width: Int, height: Int, draw: (RecordingCanvas) -> Unit) {
    setPosition(0, 0, width, height)
    val canvas = beginRecording(width, height)
    try {
      draw(canvas)
    } finally {
      endRecording()
    }
  }

  companion object {
    /** View px per node px of a progressive blur. */
    const val SCALE = BackdropScale.PROGRESSIVE

    // The array length in the gather shader.
    const val MAX_HOSTS = 8
    private const val SNAP = 64
  }
}

/** What the gather shader reads for one sheet. */
internal class GatherUniforms {
  val hosts = FloatArray(SharedFade.MAX_HOSTS * 2)
  val seen = FloatArray(SharedFade.MAX_HOSTS * 4)
  /** Three bands of every host in each array. */
  val starts = Array(ProgressiveBands.COUNT / 3) { FloatArray(SharedFade.MAX_HOSTS * 3) }
  val vertical = FloatArray(SharedFade.MAX_HOSTS)
  val places = FloatArray(ProgressiveBands.COUNT * 4)
  val sizes = FloatArray(ProgressiveBands.COUNT)

  fun clear() {
    places.fill(0f)
    sizes.fill(0f)
    starts.forEach { it.fill(0f) }
  }

  /** Sets the bands of [slots], whose rows start at [top], from a picture with [scale] px per node px. */
  fun setSlots(slots: FadeSlots, layout: FadeSheet, parts: List<FadePart>, top: Int, scale: Float) {
    slots.bands.forEachIndexed { slot, band ->
      val isBase = band == FadeSheet.BASE
      places[slot * 4] = slots.ends[slot * 2].toFloat()
      places[slot * 4 + 1] = slots.ends[slot * 2 + 1].toFloat()
      places[slot * 4 + 2] = (if (isBase) FadeSheet.BASE_PADDING else layout.origins[band * 2]).toFloat()
      places[slot * 4 + 3] = (if (isBase) layout.baseTop + FadeSheet.BASE_PADDING else layout.origins[band * 2 + 1] - top).toFloat()
      sizes[slot] = (if (isBase) FadeSheet.BASE_STEP else parts[band].step) * scale
    }
  }

  fun setHost(index: Int, fade: FadeParts, slots: FadeSlots, left: Int, top: Int, visible: Rect) {
    hosts[index * 2] = left.toFloat()
    hosts[index * 2 + 1] = top.toFloat()
    seen[index * 4] = visible.left.toFloat()
    seen[index * 4 + 1] = visible.top.toFloat()
    seen[index * 4 + 2] = visible.right.toFloat()
    seen[index * 4 + 3] = visible.bottom.toFloat()
    vertical[index] = if (fade.isVertical) 1f else 0f
    slots.bands.forEachIndexed { slot, band ->
      if (band == FadeSheet.BASE) return@forEachIndexed
      val part = fade.parts[band]
      starts[slot / 3][index * 3 + slot % 3] = (if (fade.isVertical) part.row else part.column).toFloat()
    }
  }
}

/** The shader that collects the parts of several progressive blurs into a sheet. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class GatherFadeShader(private val shader: RuntimeShader) {
  /** The sheet and the picture it is made from start at row [top] of what the effect gets. */
  fun effect(columnWidth: Int, uniforms: GatherUniforms, top: Int = 0): RenderEffect {
    shader.setFloatUniform("columnWidth", columnWidth.toFloat())
    shader.setFloatUniform("hosts", uniforms.hosts)
    shader.setFloatUniform("seen", uniforms.seen)
    shader.setFloatUniform("startsA", uniforms.starts[0])
    shader.setFloatUniform("startsB", uniforms.starts[1])
    shader.setFloatUniform("startsC", uniforms.starts[2])
    shader.setFloatUniform("vertical", uniforms.vertical)
    shader.setFloatUniform("places", uniforms.places)
    shader.setFloatUniform("sizes", uniforms.sizes)
    shader.setFloatUniform("top", top.toFloat())
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }
}

/** The shader that keeps some rows of a sheet. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class RowsShader(private val shader: RuntimeShader) {
  fun effect(top: Int, bottom: Int): RenderEffect {
    shader.setFloatUniform("rows", top.toFloat(), bottom.toFloat())
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }
}

/** The shader that draws one progressive blur from its blurred parts. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class FadeShader(private val shader: RuntimeShader) {
  /** [origins] is the left and top of each band's first px in the host's column. */
  fun effect(fade: FadeParts, origins: IntArray): RenderEffect {
    val parts = FloatArray(ProgressiveBands.COUNT * 4)
    val starts = FloatArray(ProgressiveBands.COUNT)
    val middles = FloatArray(ProgressiveBands.COUNT * 3)
    val ends = FloatArray(ProgressiveBands.COUNT)
    val weights = FloatArray(ProgressiveBands.COUNT)
    fade.parts.forEachIndexed { band, part ->
      parts[band * 4] = (origins[band * 2] - part.column).toFloat()
      parts[band * 4 + 1] = (origins[band * 2 + 1] - part.row).toFloat()
      parts[band * 4 + 2] = part.step
      val ramp = fade.ramps[band]
      starts[band] = ramp.stops[0]
      for (i in 0..2) middles[band * 3 + i] = ramp.stops[i + 1]
      ends[band] = ramp.stops[4]
      weights[band] = ramp.weight
    }
    val line = fade.line
    val x = line.x1 - line.x0
    val y = line.y1 - line.y0
    val squared = (x * x + y * y).coerceAtLeast(1e-6f)
    shader.setFloatUniform("parts", parts)
    shader.setFloatUniform("starts", starts)
    shader.setFloatUniform("middles", middles)
    shader.setFloatUniform("ends", ends)
    shader.setFloatUniform("weights", weights)
    shader.setIntUniform("count", fade.parts.size)
    shader.setFloatUniform("line", line.x0, line.y0, x / squared, y / squared)
    shader.setIntUniform("mode", fade.mode)
    shader.setFloatUniform("inset", fade.inset)
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }
}

/** Compiles the shaders of shared progressive blurs. Once one fails, every progressive blur is drawn on its own. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal object FadeShaders {
  private var failed = false
  private var gather: GatherFadeShader? = null
  private var fade: FadeShader? = null
  private var rows: RowsShader? = null

  // An effect keeps the uniforms it was made with, so one shader serves every view.
  fun gather(view: View): GatherFadeShader? =
    gather ?: compile(view, R.raw.rnblur_gather_fade)?.let { GatherFadeShader(it) }?.also { gather = it }

  fun rows(view: View): RowsShader? = rows ?: compile(view, R.raw.rnblur_rows)?.let { RowsShader(it) }?.also { rows = it }

  fun fade(view: View): FadeShader? = fade ?: compile(view, R.raw.rnblur_fade)?.let { FadeShader(it) }?.also { fade = it }

  /** Whether this device runs all of them. */
  fun compiled(view: View): Boolean = fade(view) != null && gather(view) != null && rows(view) != null

  private fun compile(view: View, id: Int): RuntimeShader? {
    if (failed) return null
    return try {
      RuntimeShader(view.resources.openRawResource(id).bufferedReader().use { it.readText() })
    } catch (e: Exception) {
      Log.w("RNBackdrop", "A progressive blur shader did not compile, so each progressive blur is drawn on its own", e)
      failed = true
      null
    }
  }
}
