package com.sbaiahmed1.reactnativeblur

import android.graphics.Rect
import android.graphics.RecordingCanvas
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.os.Build
import android.util.Log
import android.view.View
import androidx.annotation.RequiresApi

/** One capture behind several glass hosts, and one sheet of scaled px that collects each host's part and is blurred once. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class SharedGlass(val scale: Int) {
  private val capture = RenderNode("RNGlassCapture").also {
    it.setUseCompositingLayer(true, null)
    it.setClipToBounds(false)
  }
  private val sheet = RenderNode("RNGlassSheet").also { it.setUseCompositingLayer(true, null) }
  private val layout = SheetLayout(scale, PADDING)
  private val origins = FloatArray(SheetLayout.MAX_HOSTS * 2)
  private val sizes = FloatArray(SheetLayout.MAX_HOSTS * 2)
  private val lefts = IntArray(SheetLayout.MAX_HOSTS)
  private val tops = IntArray(SheetLayout.MAX_HOSTS)
  private val bounds = Rect()
  private var hostArea = 0L
  private var radius = 0f
  private var blur: RenderEffect? = null
  private var blurRadius = -1f

  fun clear() {
    layout.clear()
    bounds.setEmpty()
    hostArea = 0L
  }

  /** Adds a host at [left], [top] in root px and returns its index, or -1 when it does not fit this pass. */
  fun add(host: View, left: Int, top: Int, hostRadius: Float): Int {
    val isFirst = layout.count == 0
    val right = left + BackdropReduction.nodeSize(host.width, scale) * scale
    val bottom = top + BackdropReduction.nodeSize(host.height, scale) * scale
    val width = maxOf(bounds.right, right) - minOf(bounds.left, left)
    val height = maxOf(bounds.bottom, bottom) - minOf(bounds.top, top)
    if (!isFirst && (hostRadius != radius || width > SheetLayout.MAX_SIZE || height > SheetLayout.MAX_SIZE)) return -1
    val area = hostArea + (right - left).toLong() * (bottom - top)
    if (!isFirst && !GlassGroups.isDense(width, height, area)) return -1
    val index = layout.add(host.width, host.height)
    if (index < 0) return -1
    radius = hostRadius
    hostArea = area
    if (isFirst) bounds.set(left, top, right, bottom) else bounds.union(left, top, right, bottom)
    sizes[index * 2] = host.width.toFloat()
    sizes[index * 2 + 1] = host.height.toFloat()
    lefts[index] = left
    tops[index] = top
    return index
  }

  /** Records the passes. [drawBehind] draws in root px what every host shows. */
  fun record(shader: GatherShader, drawBehind: (RecordingCanvas) -> Unit) {
    capture.record(snapUp(bounds.width()), snapUp(bounds.height())) {
      it.translate(-bounds.left.toFloat(), -bounds.top.toFloat())
      drawBehind(it)
    }
    for (index in 0 until layout.count) {
      origins[index * 2] = (lefts[index] - bounds.left).toFloat()
      origins[index * 2 + 1] = (tops[index] - bounds.top).toFloat()
    }
    capture.setRenderEffect(RenderEffect.createChainEffect(blurFor(radius), shader.effect(layout.cells, origins, sizes, PADDING, scale)))
    sheet.record(layout.width, layout.height) { it.drawRenderNode(capture) }
  }

  /** Draws the blurred backdrop of the host at [index] with its top left corner [MARGIN] px in from the origin. */
  fun draw(canvas: RecordingCanvas, index: Int) {
    canvas.translate(MARGIN - layout.cells[index * 4], MARGIN - layout.cells[index * 4 + 1])
    canvas.drawRenderNode(sheet)
  }

  fun discard() {
    capture.discardDisplayList()
    sheet.discardDisplayList()
  }

  private fun blurFor(radius: Float): RenderEffect {
    blur?.let { if (radius == blurRadius) return it }
    blurRadius = radius
    return gpuBlurEffect(BlurRadius.scaledEffectRadius(radius, scale)).also { blur = it }
  }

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
    /** Content px kept around a host. A small lens reads past its own edge, and this far out only the edge color is left. */
    const val MARGIN = 9

    // The margin plus the reach of the blur, so no cell shows up in the margin of the next one.
    private const val PADDING = MARGIN * 2
    private const val SNAP = 64
  }
}

/** The shader that collects the hosts' parts of a capture into a sheet. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class GatherShader private constructor(private val shader: RuntimeShader) {
  fun effect(cells: FloatArray, origins: FloatArray, sizes: FloatArray, padding: Int, scale: Int): RenderEffect {
    shader.setFloatUniform("cells", cells)
    shader.setFloatUniform("origins", origins)
    shader.setFloatUniform("sizes", sizes)
    shader.setFloatUniform("padding", padding.toFloat())
    shader.setFloatUniform("scale", scale.toFloat())
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }

  companion object {
    private var failed = false

    /** The shader, or null for good once it did not compile, so each glass view blurs its own backdrop. */
    fun create(view: View): GatherShader? {
      if (failed) return null
      return try {
        val source = view.resources.openRawResource(R.raw.rnblur_gather).bufferedReader().use { it.readText() }
        GatherShader(RuntimeShader(source))
      } catch (e: Exception) {
        Log.w("RNBackdrop", "The gather shader did not compile, each glass view blurs its own backdrop", e)
        failed = true
        null
      }
    }
  }
}
