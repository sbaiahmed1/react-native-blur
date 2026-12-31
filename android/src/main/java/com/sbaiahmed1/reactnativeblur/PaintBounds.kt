package com.sbaiahmed1.reactnativeblur

import android.graphics.Matrix
import android.graphics.RectF
import android.view.View
import android.view.ViewGroup
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.views.view.ReactViewGroup

/** Where views can paint, in their parent's content space. What lies outside a view's bounds is worked out once a frame and shared by every host. */
internal class PaintBounds {
  private val overflows = HashMap<View, RectF>()
  // The same two bounds in the parent's content space. Reading a view's matrices allocates, so each view is read once a frame.
  private val ownInParent = HashMap<View, RectF>()
  private val overflowInParent = HashMap<View, RectF>()
  private val groups = HashMap<View, Int>()
  private val pool = ArrayList<RectF>()
  private var used = 0
  private var opened = 0
  private val insets = FloatArray(4)
  private val step = Matrix()

  fun clear() {
    overflows.clear()
    ownInParent.clear()
    overflowInParent.clear()
    groups.clear()
    used = 0
    opened = 0
  }

  /** Whether [view] can paint into [target], a rect in its parent's content space. */
  fun reaches(view: View, target: RectF): Boolean {
    if (RectF.intersects(ownInParent(view), target)) return true
    if (view !is ViewGroup) return false
    val overflow = overflowInParent[view] ?: takeRect().also {
      if (clipsChildren(view)) {
        it.set(ownInParent(view))
      } else {
        it.set(overflow(view))
        toParent(view, it)
      }
      overflowInParent[view] = it
    }
    return RectF.intersects(overflow, target)
  }

  /** The view groups to open to know that [view] paints nowhere near a rect. */
  fun groupsIn(view: View): Int = groups[view] ?: 0

  private fun ownInParent(view: View): RectF = ownInParent[view] ?: takeRect().also {
    ownBounds(view, it)
    toParent(view, it)
    ownInParent[view] = it
  }

  private fun takeRect(): RectF {
    if (used == pool.size) pool.add(RectF())
    return pool[used++]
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

  // [group]'s bounds grown by every descendant it does not clip, in its own space.
  private fun overflow(group: ViewGroup): RectF {
    overflows[group]?.let { return it }
    val bounds = takeRect()
    overflows[group] = bounds
    // Too many views to open every frame: keeping the view is always correct, it only costs drawing it.
    if (++opened > MAX_OPENED) {
      bounds.set(-UNBOUNDED, -UNBOUNDED, UNBOUNDED, UNBOUNDED)
      return bounds
    }
    ownBounds(group, bounds)
    val child = takeRect()
    var count = 1
    for (index in 0 until group.childCount) {
      val view = group.getChildAt(index)
      if (!isDrawnByParent(view)) continue
      if (view is ViewGroup && !clipsChildren(view)) {
        child.set(overflow(view))
        count += groupsIn(view)
      } else {
        ownBounds(view, child)
      }
      toParent(view, child)
      child.offset(-group.scrollX.toFloat(), -group.scrollY.toFloat())
      bounds.union(child)
    }
    groups[group] = count
    return bounds
  }

  // Maps [rect] from [view]'s space to its parent's content space, without a matrix for a view that is only positioned.
  private fun toParent(view: View, rect: RectF) {
    if (view.animationMatrix == null && view.matrix.isIdentity) rect.offset(view.left.toFloat(), view.top.toFloat())
    else ViewMatrices.node(view, step).mapRect(rect)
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
