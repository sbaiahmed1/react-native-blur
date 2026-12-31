package com.sbaiahmed1.reactnativeblur

import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.drawable.LayerDrawable
import android.view.View
import android.view.ViewGroup
import com.facebook.react.R
import com.facebook.react.views.view.ReactViewGroup

/** Tells which rows of a list cannot paint into a backdrop. Anything it cannot bound counts as painting there. */
internal class PaintReach(private val animations: AnimationMatrices) {
  private val levels = ArrayList<RectF>()
  private val step = Matrix()
  private val own = RectF()
  private val foreign = HashMap<Class<*>, Boolean>()
  private var visits = 0

  /** True once a frame looked at more views than leaving rows out can pay for. */
  val exhausted: Boolean
    get() = visits > MAX_VISITS

  fun beginFrame() {
    visits = 0
  }

  /** Whether [view], in a parent whose content starts at [x], [y], stays [margin] px away from the first [count] of [targets]. */
  fun misses(view: View, parentClips: Boolean, x: Float, y: Float, targets: List<RectF>, count: Int, margin: Float): Boolean {
    own.set(0f, 0f, view.width.toFloat(), view.height.toFloat())
    toParent(view, own)
    own.offset(x, y)
    // Most rows on screen end here, without a look at what is in them.
    for (index in 0 until count) if (RectF.intersects(own, targets[index])) return false
    val bounds = cover(view, parentClips, 0) ?: return false
    bounds.offset(x, y)
    bounds.inset(-margin, -margin)
    for (index in 0 until count) if (RectF.intersects(bounds, targets[index])) return false
    return true
  }

  // The bounds of [view] and of every descendant that can paint outside it, in its parent's content space, or null when unknown.
  private fun cover(view: View, parentClips: Boolean, depth: Int): RectF? {
    if (++visits > MAX_VISITS) return null
    // An elevated view casts a shadow outside its bounds.
    if (view.z != 0f || view.animation != null || animations.of(view) != null || paintsOutside(view)) return null
    if (levels.size == depth) levels.add(RectF())
    val bounds = levels[depth]
    bounds.set(0f, 0f, view.width.toFloat(), view.height.toFloat())
    if (isForeign(view)) (FOREIGN_DP * view.resources.displayMetrics.density).let { bounds.inset(-it, -it) }
    if (view is ViewGroup && !parentClips && !clipsItself(view)) {
      (view as? ReactViewGroup)?.overflowInset?.let {
        bounds.left += minOf(it.left, 0)
        bounds.top += minOf(it.top, 0)
        bounds.right -= minOf(it.right, 0)
        bounds.bottom -= minOf(it.bottom, 0)
      }
      for (index in 0 until view.childCount) {
        val child = view.getChildAt(index)
        if (!isDrawnByParent(child)) continue
        val inner = cover(child, view.clipChildren, depth + 1) ?: return null
        inner.offset(-view.scrollX.toFloat(), -view.scrollY.toFloat())
        bounds.union(inner)
      }
    }
    toParent(view, bounds)
    return bounds
  }

  // A view of another library can paint outside its bounds without a sign of it.
  private fun isForeign(view: View): Boolean =
    foreign.getOrPut(view.javaClass) { KNOWN_PACKAGES.none { view.javaClass.name.startsWith(it) } }

  private fun toParent(view: View, rect: RectF) {
    if (view.matrix.isIdentity) rect.offset(view.left.toFloat(), view.top.toFloat())
    else ViewMatrices.node(view, step, null).mapRect(rect)
  }

  // A box shadow, an outline or a filter can paint any distance away from the view.
  private fun paintsOutside(view: View): Boolean {
    if (view.getTag(R.id.filter) != null) return true
    val layers = view.background as? LayerDrawable ?: return false
    val shadow = boxShadow ?: return true
    val outline = outlineLayer ?: return true
    for (index in 0 until layers.numberOfLayers) {
      val layer = layers.getDrawable(index)?.javaClass ?: continue
      if (layer === shadow || layer === outline) return true
    }
    return false
  }

  private companion object {
    // Views looked at per frame before the lists go by their own nodes.
    const val MAX_VISITS = 2048

    // How far outside its bounds a view of another library may paint.
    const val FOREIGN_DP = 256f
    val KNOWN_PACKAGES = arrayOf("android.", "androidx.", "com.facebook.react.", "com.sbaiahmed1.reactnativeblur.")

    // React Native keeps these classes internal, and without them every layered background counts as painting outside.
    val boxShadow: Class<*>? = find { Class.forName("com.facebook.react.uimanager.drawable.OutsetBoxShadowDrawable") }
    val outlineLayer: Class<*>? = find { Class.forName("com.facebook.react.uimanager.drawable.OutlineDrawable") }

    inline fun find(lookup: () -> Class<*>): Class<*>? =
      try {
        lookup()
      } catch (e: ClassNotFoundException) {
        null
      }
  }
}
