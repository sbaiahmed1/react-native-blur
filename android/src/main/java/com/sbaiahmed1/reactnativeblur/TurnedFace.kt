package com.sbaiahmed1.reactnativeblur

import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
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
  private val edges = Path()

  /** Draws [content], whose backdrop ends at [right] and [bottom], in a view of [width] by [height] px. */
  fun draw(canvas: Canvas, width: Int, height: Int, right: Int, bottom: Int, radius: Float, content: (RecordingCanvas) -> Unit) {
    layer.setPosition(0, 0, right, bottom)
    val recording = layer.beginRecording(right, bottom)
    try {
      content(recording)
      cutCorners(recording, width, height, radius)
    } finally {
      layer.endRecording()
    }
    edges.rewind()
    edges.addRect(0f, 0f, width.toFloat(), height.toFloat(), Path.Direction.CW)
    // The straight edges are cut on the way to the screen, where the layer would only soften them.
    val save = canvas.save()
    canvas.clipPath(edges)
    canvas.drawRenderNode(layer)
    canvas.restoreToCount(save)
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
    /** Whether [values] of a matrix turn or skew, so that round corners do not stay round corners along the axes. */
    fun turns(values: FloatArray): Boolean = values[Matrix.MSKEW_X] != 0f || values[Matrix.MSKEW_Y] != 0f
  }
}
