package com.sbaiahmed1.reactnativeblur

import android.graphics.Matrix
import android.os.Build
import android.view.View
import androidx.annotation.RequiresApi

/**
 * The matrices legacy animations left on views, read once a frame. View.getAnimationMatrix creates a native matrix on every
 * call, which a frame that asks for hundreds of views pays for again in garbage collection.
 */
@RequiresApi(Build.VERSION_CODES.Q)
internal class AnimationMatrices {
  private class Entry {
    var matrix: Matrix? = null
    var frame = NEVER
    var settled = false
    var isUnder = false
    var underFrame = NEVER
  }

  private val entries = HashMap<View, Entry>()
  private var frame = 0L

  fun beginFrame() {
    frame++
  }

  /** Right before the views draw and lose their dirty flags: what changed since it was read is read again next frame. */
  fun settle() {
    for ((view, entry) in entries) if (entry.settled && !isQuiet(view)) entry.settled = false
  }

  /** Forgets the views nobody asked for this frame. */
  fun sweep() {
    val all = entries.values.iterator()
    while (all.hasNext()) if (all.next().frame != frame) all.remove()
  }

  fun clear() = entries.clear()

  /** [view]'s animation matrix, or null when it has none. */
  fun of(view: View): Matrix? {
    val entry = entries.getOrPut(view) { Entry() }
    if (entry.frame != frame) update(entry, view)
    return entry.matrix
  }

  /** Whether a legacy animation can move [view], from itself or from a view above it up to [root]. */
  fun isAnimated(view: View, root: View): Boolean {
    val entry = entries.getOrPut(view) { Entry() }
    if (entry.underFrame == frame) return entry.isUnder
    val parent = view.parent as? View
    val animated = view.animation != null || of(view) != null || (view !== root && parent != null && isAnimated(parent, root))
    entry.isUnder = animated
    entry.underFrame = frame
    return animated
  }

  // A matrix comes from drawing an animation or from a call that leaves the parent dirty, so a quiet view that had none has none.
  private fun isQuiet(view: View): Boolean = view.animation == null && !view.isDirty && (view.parent as? View)?.isDirty == false

  private fun update(entry: Entry, view: View) {
    val quiet = isQuiet(view)
    if (!quiet || !entry.settled || entry.frame != frame - 1) {
      entry.matrix = view.animationMatrix
      entry.settled = quiet && entry.matrix == null
    }
    entry.frame = frame
  }

  private companion object {
    const val NEVER = -2L
  }
}
