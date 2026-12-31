package com.sbaiahmed1.reactnativeblur

import android.content.Context
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader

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

  // Each band is a blur masked to its part of the fade, drawn over the weaker ones.
  private fun createBlurEffect(): RenderEffect {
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
    stripNodes.forEach { it.node.discardDisplayList() }
    stripNodes.clear()
  }

  private fun drawStrips(canvas: Canvas, backdrop: RenderNode) {
    for (item in stripNodes) {
      if (!item.node.hasDisplayList()) {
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

  override fun cleanup() {
    super.cleanup()
    dropStrips()
  }

  override fun drawBackdrop(canvas: Canvas, node: RenderNode) {
    if (wantsBackdrop) {
      if (stripNodes.isEmpty()) canvas.drawRenderNode(node) else drawStrips(canvas, node)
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
    updateMask()
  }

  override fun setBlurAmount(amount: Float) {
    blurAmount = amount
    markEffectDirty()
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
    markEffectDirty()
    updateMask()
  }

  override fun setStartOffset(offset: Float) {
    startOffset = offset.coerceIn(0f, 1f)
    markEffectDirty()
    updateMask()
  }

  override fun setFadeCurve(curve: String) {
    fadeCurve = FadeCurve.fromString(curve)
    markEffectDirty()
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
