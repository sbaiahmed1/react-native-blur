package com.sbaiahmed1.reactnativeblur

import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RecordingCanvas
import android.graphics.RectF
import android.graphics.RenderNode
import android.os.Build
import androidx.annotation.RequiresApi

/** The backdrop of a turned view, with its round corners cut in a layer of its own, where Skia needs no mask from the CPU. */
@RequiresApi(Build.VERSION_CODES.Q)
internal class TurnedFace {
  private val layer = RenderNode("RNBackdropFace").also { it.setUseCompositingLayer(true, null) }
  private val eraser = Paint(Paint.ANTI_ALIAS_FLAG).also { it.blendMode = BlendMode.DST_OUT }
  private val outer = RectF()
  private val inner = RectF()

  /** Draws [content] in a view of [width] by [height] px. */
  fun draw(canvas: Canvas, width: Int, height: Int, radius: Float, content: (RecordingCanvas) -> Unit) {
    layer.setPosition(-BORDER, -BORDER, width + BORDER, height + BORDER)
    val recording = layer.beginRecording(width + BORDER * 2, height + BORDER * 2)
    try {
      recording.translate(BORDER.toFloat(), BORDER.toFloat())
      recording.clipRect(0, 0, width, height)
      content(recording)
      cutCorners(recording, width, height, radius)
    } finally {
      layer.endRecording()
    }
    canvas.drawRenderNode(layer)
  }

  private fun cutCorners(canvas: Canvas, width: Int, height: Int, radius: Float) {
    val corner = Math.ceil(minOf(radius, width / 2f, height / 2f).toDouble()).toInt()
    inner.set(0f, 0f, width.toFloat(), height.toFloat())
    outer.set(-1f, -1f, width + 1f, height + 1f)
    for (left in intArrayOf(0, width - corner)) {
      for (top in intArrayOf(0, height - corner)) {
        val save = canvas.save()
        canvas.clipRect(left, top, left + corner, top + corner)
        canvas.drawDoubleRoundRect(outer, 0f, 0f, inner, radius, radius, eraser)
        canvas.restoreToCount(save)
      }
    }
  }

  fun discard() = layer.discardDisplayList()

  companion object {
    /** Clear px around the view in the layer. The renderer mixes them into the edges as it turns the layer, which smooths them on every GPU. */
    const val BORDER = 1

    /** Whether [values] of a matrix turn or skew, so that round corners do not stay round corners along the axes. */
    fun turns(values: FloatArray): Boolean = values[Matrix.MSKEW_X] != 0f || values[Matrix.MSKEW_Y] != 0f
  }
}
