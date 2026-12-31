package com.sbaiahmed1.reactnativeblur

import android.content.Context
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.os.Build

/** ProgressiveBlurView on API 31+: blurs of the backdrop whose radius ramps across the fade, under a tint ramp. */
internal class EngineProgressiveBlurView(context: Context) : BackdropHostView(context), ProgressiveBlurViewProps {
  private var blurAmount = BlurRadius.DEFAULT_AMOUNT
  private var direction = "topToBottom"
  private var startOffset = 0f
  private var fadeCurve = FadeCurve.EASE_IN
  private var blurType = "regular"
  private var materialTint: Int? = null
  private var overlayColor = Color.TRANSPARENT
  private val overlayPaint = Paint()
  private val edges = Path()
  private val fallbackPaint = Paint()
  private var fallbackShaderColor = Color.TRANSPARENT

  override val downsample: Int = BackdropScale.PROGRESSIVE
  override val effect = BackdropEffect { createBlurEffect() }

  override val wantsBackdrop: Boolean
    get() = ProgressiveBands.weight(ProgressiveBands.plateauSigmaPx(blurAmount, density) / backdropScale) > 0f

  override val wantsBlur: Boolean
    get() = ProgressiveBands.plateauSigmaPx(blurAmount, density) > 0f

  private val density: Float
    get() = resources.displayMetrics.density

  private class StripNode(val strip: Strip, val node: RenderNode)

  // Weakest band first, as they are drawn.
  private val stripNodes = ArrayList<StripNode>()
  private var stripScale = 0
  private var stripWidth = 0
  private var stripHeight = 0
  // The backdrop node the strips draw.
  private var stripBackdrop: RenderNode? = null

  private var fadeCache: FadeParts? = null
  private var fadeFits = false

  override val backdropPlaces: Int
    get() = maxOf(1, stripNodes.size)

  override val sharedBlurRadius: Float?
    get() = if (fadeParts == null) null else ProgressiveBands.plateauSigmaPx(blurAmount, density)

  override val fadeParts: FadeParts?
    get() {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || width <= 0 || height <= 0 || !wantsBackdrop) return null
      if (maxOf(width, height) >= SheetLayout.MAX_SIZE || !FadeShaders.compiled(this)) return null
      val fade = fadeCache ?: createFadeParts().also { created ->
        fadeCache = created
        fadeFits = created.parts.isNotEmpty() && FadeSheet().also { it.place(listOf(created)) }.fits(1)
      }
      return if (fadeFits) fade else null
    }

  private fun createFadeParts(): FadeParts {
    val scale = downsample
    val mode = FadeParts.modeOf(direction)
    val solid = mode == FadeParts.EDGE && startOffset >= 1f
    val line = ProgressiveMask.spec(direction, startOffset, width.toFloat(), height.toFloat())
    return FadeParts(
      ProgressiveBands.ramps(blurAmount, solid, scale, density, fadeCurve),
      line.copy(x0 = line.x0 / scale, y0 = line.y0 / scale, x1 = line.x1 / scale, y1 = line.y1 / scale),
      mode,
      if (mode == FadeParts.CENTER) startOffset.coerceIn(0.01f, 0.3f) else startOffset.coerceIn(0f, 0.3f),
      BackdropReduction.nodeSize(width, scale),
      BackdropReduction.nodeSize(height, scale)
    )
  }

  private fun markFadeDirty() {
    fadeCache = null
    markEffectDirty()
  }

  // Each band is a blur masked to its part of the fade, drawn over the weaker ones.
  private fun createBlurEffect(): RenderEffect {
    val origins = fadeOrigins
    if (origins != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val fade = fadeParts
      val shader = FadeShaders.fade(this)
      if (fade != null && shader != null && origins.size == fade.parts.size * 2) {
        dropStrips()
        return shader.effect(fade, origins)
      }
    }
    val bands = ProgressiveBands.bands(
      blurAmount, direction, startOffset, width.toFloat(), height.toFloat(), backdropScale, density, fadeCurve
    )
    if (!isPlatformBackdrop && bands.size > 1 && ProgressiveStrips.pays(bands[0], backdropScale, width, height)) {
      updateStrips(bands)
      return RenderEffect.createOffsetEffect(0f, 0f)
    }
    dropStrips()
    var stack: RenderEffect? = null
    for (band in bands.asReversed()) {
      val masked = maskedBlur(band)
      stack = stack?.let { RenderEffect.createBlendModeEffect(it, masked, BlendMode.SRC_OVER) } ?: masked
    }
    return stack ?: gpuBlurEffect(0f)
  }

  private fun maskedBlur(band: Band): RenderEffect {
    val mask = RenderEffect.createShaderEffect(gradient(band.mask, OPAQUE))
    return RenderEffect.createBlendModeEffect(gpuBlurEffect(band.radius), mask, BlendMode.DST_IN)
  }

  // The renderer filters only what the clip shows, so a band drawn in its own strips skips the px a stronger one hides.
  private fun updateStrips(bands: List<Band>) {
    val scale = backdropScale
    val strips = ArrayList<Strip>()
    val effects = ArrayList<RenderEffect>()
    for (k in bands.indices.reversed()) {
      val effect = maskedBlur(bands[k])
      for (strip in ProgressiveStrips.of(bands[k], bands.getOrNull(k - 1)?.mask, scale, width, height)) {
        strips.add(strip)
        effects.add(effect)
      }
    }
    // API 31 asks for a new effect on every frame, so the view only draws again when the strips themselves changed.
    if (scale != stripScale || width != stripWidth || height != stripHeight || strips != stripNodes.map { it.strip }) {
      dropStrips()
      stripScale = scale
      stripWidth = width
      stripHeight = height
      strips.mapTo(stripNodes) { StripNode(it, createStripNode(scale)) }
      invalidate()
    }
    stripNodes.forEachIndexed { index, item -> item.node.setRenderEffect(effects[index]) }
  }

  private fun createStripNode(scale: Int) = RenderNode("RNBackdropStrip").also {
    it.setPosition(0, 0, BackdropReduction.nodeSize(width, scale), BackdropReduction.nodeSize(height, scale))
    it.setPivotX(0f)
    it.setPivotY(0f)
    it.setScaleX(scale.toFloat())
    it.setScaleY(scale.toFloat())
  }

  private fun dropStrips() {
    if (stripNodes.isNotEmpty()) invalidate()
    stripNodes.forEach { it.node.discardDisplayList() }
    stripNodes.clear()
    stripBackdrop = null
  }

  private fun drawStrips(canvas: Canvas, backdrop: RenderNode) {
    val moved = backdrop !== stripBackdrop
    stripBackdrop = backdrop
    for (item in stripNodes) {
      if (moved || !item.node.hasDisplayList()) {
        val recording = item.node.beginRecording()
        try {
          recording.scale(1f / stripScale, 1f / stripScale)
          recording.drawRenderNode(backdrop)
        } finally {
          item.node.endRecording()
        }
      }
      val save = canvas.save()
      canvas.clipRect(item.strip.left, item.strip.top, item.strip.right, item.strip.bottom)
      canvas.drawRenderNode(item.node)
      canvas.restoreToCount(save)
    }
  }

  // A node of shared parts can be larger than the view.
  private fun drawClipped(canvas: Canvas, node: RenderNode) {
    val save = canvas.save()
    if (turned) {
      // Only a path clips with smooth edges.
      edges.rewind()
      edges.addRect(0f, 0f, width.toFloat(), height.toFloat(), Path.Direction.CW)
      canvas.clipPath(edges)
    } else {
      canvas.clipRect(0, 0, width, height)
    }
    canvas.drawRenderNode(node)
    canvas.restoreToCount(save)
  }

  override fun cleanup() {
    super.cleanup()
    fadeOrigins = null
    dropStrips()
  }

  override fun drawBackdrop(canvas: Canvas, node: RenderNode) {
    if (wantsBackdrop) {
      if (stripNodes.isEmpty()) drawClipped(canvas, node) else drawStrips(canvas, node)
    }
    drawSoftwareFallback(canvas)
  }

  override fun drawSoftwareFallback(canvas: Canvas) {
    if (Color.alpha(overlayColor) == 0 || overlayPaint.shader == null) return
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), overlayPaint)
  }

  // The color fades out toward the clear edge as the tint does.
  override fun drawFallbackColor(canvas: Canvas, color: Int) {
    if (width <= 0 || height <= 0) return
    if (fallbackPaint.shader == null || color != fallbackShaderColor) {
      fallbackPaint.shader = gradient(tintSpec(), color)
      fallbackShaderColor = color
    }
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), fallbackPaint)
  }

  private fun tintSpec(): MaskSpec =
    ProgressiveMask.tintSpec(direction, startOffset, width.toFloat(), height.toFloat(), fadeCurve)

  private fun updateMask() {
    overlayColor = ProgressiveMask.tintColor(materialTint, blurType, blurAmount)
    if (width <= 0 || height <= 0) return
    overlayPaint.shader = gradient(tintSpec(), overlayColor)
    fallbackPaint.shader = null
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    fadeCache = null
    updateMask()
  }

  override fun setBlurAmount(amount: Float) {
    blurAmount = amount
    markFadeDirty()
    updateMask()
  }

  override fun setBlurType(type: String) {
    blurType = type
    updateMask()
  }

  override fun setMaterialTint(color: Int?) {
    materialTint = color
    updateMask()
  }

  // A progressive blur draws no saturation and keeps blurAmount as its radius, as on iOS.
  override fun setMaterialSaturation(saturation: Float) = Unit
  override fun setMaterialRadius(radiusDp: Float) = Unit

  // The engine records its backdrop at its own scale. This only sizes QmBlurView's capture.
  override fun setDownsample(factor: Float) = Unit

  override fun setDirection(direction: String) {
    this.direction = ProgressiveMask.normalizeDirection(direction)
    markFadeDirty()
    updateMask()
  }

  override fun setStartOffset(offset: Float) {
    startOffset = offset.coerceIn(0f, 1f)
    markFadeDirty()
    updateMask()
  }

  override fun setFadeCurve(curve: String) {
    fadeCurve = FadeCurve.fromString(curve)
    markFadeDirty()
    updateMask()
  }

  private companion object {
    const val OPAQUE = -1

    fun gradient(spec: MaskSpec, color: Int): Shader = LinearGradient(
      spec.x0, spec.y0, spec.x1, spec.y1,
      ProgressiveMask.overlayColors(color, spec.alphas), spec.positions, Shader.TileMode.CLAMP
    )
  }
}
