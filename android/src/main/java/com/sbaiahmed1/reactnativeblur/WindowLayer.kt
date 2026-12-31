package com.sbaiahmed1.reactnativeblur

import android.graphics.RecordingCanvas
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.RenderNode
import android.os.Build
import androidx.annotation.RequiresApi

/** The window behind a Modal, drawn once a frame into a layer that every blur view at a whole px offset reads. */
@RequiresApi(Build.VERSION_CODES.Q)
internal class WindowLayer {
  private val node = RenderNode("RNBackdropWindow").also { it.setUseCompositingLayer(true, null) }
  private val readers = HashSet<BackdropHostView>()
  private val bounds = Rect()
  private var readPixels = 0L

  /** What the hosts read, in px of the root. */
  val area: RectF
    get() = RectF(bounds)

  fun beginFrame() {
    readers.clear()
    readPixels = 0L
    bounds.setEmpty()
  }

  /** Adds [host], which reads [width] by [height] px of the root from [left], [top]. */
  fun add(host: BackdropHostView, left: Int, top: Int, width: Int, height: Int) {
    readers.add(host)
    readPixels += width.toLong() * height
    bounds.union(left, top, left + width, top + height)
  }

  /** Records the layer with [draw], in px of the root, when enough hosts read it to pay for it. */
  fun record(draw: (RecordingCanvas) -> Unit) {
    if (!pays(readers.size, readPixels, bounds.width().toLong() * bounds.height())) {
      discard()
      return
    }
    node.setPosition(bounds)
    val canvas = node.beginRecording(bounds.width(), bounds.height())
    try {
      canvas.translate(-bounds.left.toFloat(), -bounds.top.toFloat())
      draw(canvas)
    } finally {
      node.endRecording()
    }
  }

  /** Draws the layer on a canvas in px of the root. False when [host] has to draw the window itself. */
  fun draw(canvas: RecordingCanvas, host: BackdropHostView): Boolean {
    if (host !in readers) return false
    canvas.drawRenderNode(node)
    return true
  }

  fun discard() {
    readers.clear()
    node.discardDisplayList()
  }

  companion object {
    private const val MIN_READS = 2

    /** Blur views next to each other or far apart read few px twice, and then the layer costs more than it saves. */
    fun pays(readers: Int, readPixels: Long, layerPixels: Long): Boolean = readers > 1 && readPixels >= MIN_READS * layerPixels
  }
}
