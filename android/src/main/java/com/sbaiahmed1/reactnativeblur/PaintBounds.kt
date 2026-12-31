package com.sbaiahmed1.reactnativeblur

import android.graphics.Matrix
import android.graphics.RectF
import android.os.Build
import android.view.View
import android.view.ViewGroup
import androidx.annotation.RequiresApi
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.views.view.ReactViewGroup

/** Where views can paint, in their parent's content space, worked out once a frame and shared by every host. */
@RequiresApi(Build.VERSION_CODES.Q)
internal class PaintBounds(private val animations: AnimationMatrices) {
  private class Entry {
    // The bounds React Native reports and those of every descendant that is not clipped, both in the parent's content space.
    val own = RectF()
    val overflow = RectF()
    var frame = -1L
    var overflowFrame = -1L
    // The view groups opened to work out the overflow.
    var groups = 0
  }

  private val entries = HashMap<View, Entry>()
  private var frame = 0L
  private var opened = 0
  private var used = 0
  private val insets = FloatArray(4)
  private val step = Matrix()

  fun beginFrame() {
    frame++
    opened = 0
    used = 0
  }

  /** Forgets the views nobody asked for this frame. */
  fun endFrame() {
    if (entries.size > used) entries.values.removeAll { it.frame != frame }
  }

  fun clear() = entries.clear()

  /** Whether [view] can paint into [target], a rect in its parent's content space. */
  fun reaches(view: View, target: RectF): Boolean {
    val entry = entryOf(view)
    if (RectF.intersects(entry.own, target)) return true
    if (view !is ViewGroup || (entry.overflowFrame != frame && clipsChildren(view))) return false
    return RectF.intersects(overflow(view, entry), target)
  }

  /** The view groups to open to know that [view] paints nowhere near a rect. */
  fun groupsIn(view: View): Int = entries[view]?.let { if (it.overflowFrame == frame) it.groups else 0 } ?: 0

  private fun entryOf(view: View): Entry {
    val entry = entries.getOrPut(view) { Entry() }
    if (entry.frame == frame) return entry
    entry.frame = frame
    used++
    ownBounds(view, entry.own)
    toParent(view, entry.own)
    return entry
  }

  // The bounds React Native reports for the view and its overflow. That misses natively animated transforms, which overflow() finds.
  private fun ownBounds(view: View, out: RectF) {
    val inset = (view as? ReactViewGroup)?.overflowInset
    if (inset == null) {
      out.set(0f, 0f, view.width.toFloat(), view.height.toFloat())
    } else {
      OverflowBounds.write(view.width, view.height, inset.left, inset.top, inset.right, inset.bottom, insets)
      out.set(insets[0], insets[1], insets[2], insets[3])
    }
  }

  // [group]'s bounds grown by every descendant it does not clip.
  private fun overflow(group: ViewGroup, entry: Entry): RectF {
    val bounds = entry.overflow
    if (entry.overflowFrame == frame) return bounds
    entry.overflowFrame = frame
    entry.groups = 0
    // Too many views to open every frame: keeping the view is always correct, it only costs drawing it.
    if (++opened > MAX_OPENED) {
      bounds.set(-UNBOUNDED, -UNBOUNDED, UNBOUNDED, UNBOUNDED)
      return bounds
    }
    ownBounds(group, bounds)
    var count = 1
    bounds.offset(group.scrollX.toFloat(), group.scrollY.toFloat())
    for (index in 0 until group.childCount) {
      val view = group.getChildAt(index)
      if (!isDrawnByParent(view)) continue
      val child = entryOf(view)
      if (view is ViewGroup && !clipsChildren(view)) {
        bounds.union(overflow(view, child))
        count += child.groups
      } else {
        bounds.union(child.own)
      }
    }
    entry.groups = count
    bounds.offset(-group.scrollX.toFloat(), -group.scrollY.toFloat())
    toParent(group, bounds)
    return bounds
  }

  // Maps [rect] from [view]'s space to its parent's content space, without a matrix for a view that is only positioned.
  private fun toParent(view: View, rect: RectF) {
    val animation = animations.of(view)
    if (animation == null && view.matrix.isIdentity) rect.offset(view.left.toFloat(), view.top.toFloat())
    else ViewMatrices.node(view, step, animation).mapRect(rect)
  }

  private fun clipsChildren(group: ViewGroup): Boolean {
    if (group.clipChildren || group.clipToOutline || group.clipBounds != null) return true
    // React Native views keep clipChildren off and clip overflow: hidden and scroll in their own dispatchDraw.
    val overflow = (group as? ReactOverflowView)?.overflow
    return overflow == "hidden" || overflow == "scroll"
  }

  private companion object {
    // View groups opened per frame to look for overflow before the rest are kept without looking further.
    const val MAX_OPENED = 512
    const val UNBOUNDED = 1e7f
  }
}
