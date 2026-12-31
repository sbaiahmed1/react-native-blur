package com.sbaiahmed1.reactnativeblur

import android.graphics.Canvas
import android.graphics.Outline
import android.graphics.RecordingCanvas
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.RenderNode
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.OverScroller
import android.widget.ScrollView
import androidx.annotation.RequiresApi
import com.facebook.react.R
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.views.scroll.ReactScrollView
import com.facebook.react.views.swiperefresh.ReactSwipeRefreshLayout
import com.facebook.react.views.view.ReactViewGroup
import java.lang.reflect.Method

/** Stands in for a view that holds a long list, without the rows that reach no backdrop, since hwui walks every node it is given. */
@RequiresApi(Build.VERSION_CODES.S)
internal class ListReplay(
  // Whether the lists are in the window behind a Modal, which draws on its own.
  private val behindWindow: Boolean = false
) {
  private class Root(val view: View) {
    val node = RenderNode("RNBackdropList").also { it.setClipToBounds(false) }
    val targets = ArrayList<RectF>()
    val parts = HashMap<View, Part>()
    var count = 0
    var frame = -1L
    // The frame until which it goes by its own node, after its rows took too long to look at.
    var restsUntil = 0L
    val still = StillViews()

    fun discard() {
      node.discardDisplayList()
      parts.values.forEach { it.discard() }
    }
  }

  // A view on the way down to the rows.
  private class Part {
    val node = RenderNode("RNBackdropListPart")
    var background: RenderNode? = null
    var frame = -1L

    fun discard() {
      node.discardDisplayList()
      background?.discardDisplayList()
    }
  }

  private val roots = HashMap<View, Root>()
  private val watches = HashMap<ScrollView, ScrollWatch>()
  private val watched = HashSet<View>()
  private val holders = HashMap<View, Boolean>()
  private val animations = AnimationMatrices()
  private val reach = PaintReach(animations)
  private var frame = 0L
  private var opened = 0
  // True from right before the views draw until recordDrawn, or until the next frame when no host drew.
  private var late = false
  private val outline = Outline()
  private val outlineRect = Rect()

  fun beginFrame() {
    frame++
    holders.clear()
    opened = 0
  }

  /** The node to draw in place of [view]'s own for a backdrop that shows [target] of its parent, or null to draw its own. */
  fun nodeFor(view: View, target: RectF): RenderNode? {
    if (view.z != 0f || !holdsList(view)) return null
    val root = roots.getOrPut(view) { Root(view) }
    if (root.frame != frame) {
      root.frame = frame
      root.count = 0
    }
    if (frame < root.restsUntil) return null
    if (root.count == root.targets.size) root.targets.add(RectF())
    root.targets[root.count++].set(target)
    if (!root.node.hasDisplayList()) record(root, null)
    return root.node
  }

  /** Called right before the window behind draws. */
  fun beforeBehindDraws() {
    animations.settle()
    for ((view, watch) in watches) watch.beforeDraw(!view.isDirty, ScrollInput.mayFling(view))
  }

  /** Records the lists of the window behind as it last drew them. */
  fun recordBehind() {
    for (watch in watches.values) watch.beginRead()
    record(false, false)
  }

  /** Called right before the views draw. Returns whether [recordDrawn] has to follow, because an animation in a [dirty] window can move a list while it draws. */
  fun record(dirty: Boolean, afterPause: Boolean): Boolean {
    if (late) finish()
    animations.beginFrame()
    reach.beginFrame()
    val entries = roots.values.iterator()
    while (entries.hasNext()) {
      val root = entries.next()
      if (root.frame == frame) continue
      root.discard()
      entries.remove()
    }
    if (dirty) {
      for ((view, watch) in watches) {
        watch.wasClean = !view.isDirty
        watch.wasFlung = ScrollInput.mayFling(view)
      }
    } else if (!behindWindow) {
      for (watch in watches.values) watch.wasClean = true
    }
    late = dirty && roots.isNotEmpty() && !(afterPause && watches.values.none { it.wasFlung })
    if (late) {
      // Its own node is right in any case, so it stays when no host draws after the list.
      for (root in roots.values) if (root.count > 0) record(root, null)
    } else {
      for (root in roots.values) recordByValue(root)
    }
    animations.settle()
    if (!late) finish()
    return late
  }

  /** Records the lists that drew before [host], which is drawing now, by value. */
  fun recordDrawn(host: View) {
    if (!late) return
    for (root in roots.values) if (drawsBefore(root.view, host)) recordByValue(root)
    finish()
  }

  private fun recordByValue(root: Root) {
    if (root.count == 0) return
    val isStill = !behindWindow || root.still.areStill(viewsAround(root.view, 1), SystemClock.uptimeMillis())
    // The lists are watched during the wait too, so the copy starts right after it.
    if (!isStill) watchLists(root.view)
    record(root, if (isStill) replay(root.view, root, 0f, 0f, false) else null)
    if (reach.exhausted) root.restsUntil = frame + REST_FRAMES
    dropUnusedParts(root)
  }

  // A parent that has nothing new to draw visits its children by index, not in paint order.
  private fun drawsBefore(view: View, host: View): Boolean {
    var child = view
    while (true) {
      val parent = child.parent as? ViewGroup ?: return false
      var other = host
      while (other.parent !== parent) other = other.parent as? View ?: break
      if (other.parent === parent) return parent.indexOfChild(child) < parent.indexOfChild(other)
      child = parent
    }
  }

  private fun finish() {
    late = false
    // A list that missed a frame may have started to stretch in it.
    watches.keys.retainAll(watched)
    watched.clear()
    animations.sweep()
  }

  private fun dropUnusedParts(root: Root) {
    val parts = root.parts.values.iterator()
    while (parts.hasNext()) {
      val part = parts.next()
      if (part.frame == frame) continue
      part.discard()
      parts.remove()
    }
  }

  fun clear() {
    late = false
    watched.clear()
    roots.values.forEach { it.discard() }
    roots.clear()
    watches.clear()
    holders.clear()
    animations.clear()
  }

  private fun record(root: Root, replayed: RenderNode?) {
    val canvas = root.node.beginRecording(root.view.width, root.view.height)
    try {
      (replayed ?: RenderNodeAccess.nodeOf(root.view))?.let { canvas.drawRenderNode(it) }
    } finally {
      root.node.endRecording()
    }
  }

  private fun holdsList(view: View): Boolean {
    if (view !is ViewGroup || !isKnown(view)) return false
    return holders.getOrPut(view) {
      if (++opened > MAX_OPENED) return@getOrPut false
      if (view is ReactScrollView) return@getOrPut listOf(view) != null
      for (index in 0 until view.childCount) if (holdsList(view.getChildAt(index))) return@getOrPut true
      false
    }
  }

  // A hash of the views on the way down to the lists and of the children next to them, without the rows.
  private fun viewsAround(group: View, hash: Int): Int {
    if (group !is ViewGroup || group is ReactScrollView || !holdsList(group)) return hash
    var result = hash
    for (index in 0 until group.childCount) {
      val child = group.getChildAt(index)
      result = viewsAround(child, (result * 31 + System.identityHashCode(child)) * 31 + child.visibility)
    }
    return result
  }

  private fun watchLists(group: View) {
    if (group !is ViewGroup || group.isDirty || !holdsList(group)) return
    if (group is ReactScrollView) {
      watch(group)
      return
    }
    for (index in 0 until group.childCount) watchLists(group.getChildAt(index))
  }

  private fun listOf(scroller: ReactScrollView): ViewGroup? {
    if (scroller.childCount != 1) return null
    val content = scroller.getChildAt(0)
    return if (content.javaClass === ReactViewGroup::class.java && (content as ViewGroup).childCount >= MIN_ROWS) content else null
  }

  private fun isKnown(view: View): Boolean {
    if (behindWindow) return PlainGroups.isPlain(view as ViewGroup)
    val type = view.javaClass
    return type === ReactViewGroup::class.java || type === ReactScrollView::class.java || type === ReactSwipeRefreshLayout::class.java
  }

  // [group] by value, in a parent whose content starts at [x], [y] of the root's parent, or null when its own node has to draw.
  private fun replay(group: View, root: Root, x: Float, y: Float, isList: Boolean): RenderNode? {
    if (group !is ViewGroup || (!isList && !holdsList(group))) return null
    // What changed after its own draw shows on the next frame only.
    if ((late || behindWindow) && group.isDirty) return null
    var bars = ScrollWatch.Bars.HIDDEN
    if (group is ReactScrollView) {
      val watch = watch(group) ?: return null
      if (watch.mayStretch || !drawsOnlyContent(group)) return null
      if (group.isVerticalScrollBarEnabled) bars = watch.bars(group.scrollBarDefaultDelayBeforeFade, group.isScrollbarFadingEnabled)
    }
    val own = RenderNodeAccess.nodeOf(group) ?: return null
    if (!own.hasDisplayList() || own.alpha != 1f || !isPlain(group)) return null
    val left = x + group.left + group.translationX
    val top = y + group.top + group.translationY
    if (bars == ScrollWatch.Bars.UNKNOWN && reachesBars(group, root, left, top)) return null
    if (bars == ScrollWatch.Bars.SHOWN && !ScrollBars.available) return null

    val part = root.parts.getOrPut(group) { Part() }
    part.frame = frame
    val node = part.node
    node.setPosition(group.left, group.top, group.right, group.bottom)
    node.setTranslationX(group.translationX)
    node.setTranslationY(group.translationY)
    node.setClipToBounds((group.parent as? ViewGroup)?.clipChildren ?: true)
    val scrollX = group.scrollX.toFloat()
    val scrollY = group.scrollY.toFloat()
    val margin = MARGIN_DP * group.resources.displayMetrics.density
    var exact = true
    val canvas = node.beginRecording(group.width, group.height)
    try {
      drawBackground(canvas, group, part)
      canvas.translate(-scrollX, -scrollY)
      if (clipsToPadding(group)) {
        canvas.clipRect(scrollX + group.paddingLeft, scrollY + group.paddingTop, scrollX + group.width - group.paddingRight, scrollY + group.height - group.paddingBottom)
      }
      val overflow = (group as? ReactOverflowView)?.overflow
      if (overflow == "hidden" || overflow == "scroll") BackgroundStyleApplicator.clipToPaddingBox(group, canvas)
      val content = (group as? ReactScrollView)?.let { listOf(it) }
      val customOrder = ChildDrawingOrder.isEnabled(group)
      val count = group.childCount
      val ordersByZ = behindWindow && group !is ReactViewGroup
      if (ordersByZ) canvas.enableZ()
      for (position in 0 until count) {
        val child = group.getChildAt(if (customOrder) group.getChildDrawingOrder(position) else position)
        if (!isDrawnByParent(child)) continue
        // React Native draws an elevated child and a blended one in its own way.
        if ((child.z != 0f && !ordersByZ) || child.getTag(R.id.mix_blend_mode) != null) {
          exact = false
          break
        }
        val childNode = if (child === content || !isList && holdsList(child)) {
          replay(child, root, left - scrollX, top - scrollY, child === content) ?: RenderNodeAccess.nodeOf(child)
        } else {
          if (reach.misses(child, group.clipChildren, left - scrollX, top - scrollY, root.targets, root.count, margin)) continue
          RenderNodeAccess.nodeOf(child)
        }
        if (childNode == null || reach.exhausted) {
          exact = false
          break
        }
        canvas.drawRenderNode(childNode)
      }
      if (ordersByZ) canvas.disableZ()
      if (exact && bars == ScrollWatch.Bars.SHOWN) exact = ScrollBars.draw(group, canvas)
    } finally {
      node.endRecording()
    }
    return if (exact) node else null
  }

  // Null while the list behind has scrolled and not drawn it yet.
  private fun watch(scroller: ReactScrollView): ScrollWatch? {
    val watch = watches.getOrPut(scroller) { ScrollWatch() }
    if (behindWindow && watch.isAhead(SystemClock.uptimeMillis(), scroller.scrollY)) {
      watched.add(scroller)
      return null
    }
    if (watched.add(scroller)) {
      val atEdge = !scroller.canScrollVertically(-1) || !scroller.canScrollVertically(1)
      watch.update(SystemClock.uptimeMillis(), watch.wasClean, scroller.scrollY, atEdge, ScrollInput.mayTouch(scroller), watch.wasFlung)
    }
    return watch
  }

  // Whether a ScrollView paints nothing but its background, its content and its scrollbar.
  private fun drawsOnlyContent(scroller: ReactScrollView): Boolean {
    val content = scroller.getChildAt(0) ?: return false
    // A shorter list may fill the space under it with endFillColor.
    return content.bottom >= scroller.height && scroller.scrollIndicators == 0 && !scroller.isHorizontalScrollBarEnabled &&
      !scroller.isVerticalFadingEdgeEnabled && !scroller.isHorizontalFadingEdgeEnabled
  }

  // Whether [group] draws its background, its clip and its children, with no property but its place.
  private fun isPlain(group: ViewGroup): Boolean {
    if (group.animation != null || animations.of(group) != null || group.layerType != View.LAYER_TYPE_NONE) return false
    if (group.clipToOutline && !(behindWindow && group.parent !is View && isOutlineWhole(group))) return false
    if (group.clipBounds != null || group.foreground != null || group.z != 0f) return false
    if (group.getTag(R.id.filter) != null || (group.isFocused && !group.isInTouchMode)) return false
    if (hasPadding(group) && !(behindWindow && group !is ReactViewGroup && group !is ReactScrollView)) return false
    if (!group.matrix.isIdentity &&
      (group.scaleX != 1f || group.scaleY != 1f || group.rotation != 0f || group.rotationX != 0f || group.rotationY != 0f)
    ) return false
    val background = group.background ?: return true
    // A view that changed size gives its background the new bounds only when it draws, and a ripple animates on its own.
    val bounds = background.bounds
    return !background.isStateful && bounds.left == 0 && bounds.top == 0 && bounds.right == group.width && bounds.bottom == group.height
  }

  private fun hasPadding(group: ViewGroup): Boolean =
    group.paddingLeft != 0 || group.paddingTop != 0 || group.paddingRight != 0 || group.paddingBottom != 0

  private fun clipsToPadding(group: ViewGroup): Boolean = group.clipToPadding && hasPadding(group)

  // The top view of a window clips to an outline that is the window itself unless its corners are round.
  private fun isOutlineWhole(view: View): Boolean {
    outline.setEmpty()
    view.outlineProvider?.getOutline(view, outline)
    return outline.getRect(outlineRect) && outline.radius == 0f && outlineRect.contains(0, 0, view.width, view.height)
  }

  // In a node that receives projected ripples, as the background node of a view does.
  private fun drawBackground(canvas: RecordingCanvas, group: ViewGroup, part: Part) {
    val background = group.background ?: return
    val node = part.background ?: RenderNode("RNBackdropListBackground").also {
      it.setClipToBounds(false)
      it.setProjectionReceiver(true)
      part.background = it
    }
    node.setPosition(0, 0, group.width, group.height)
    val recording = node.beginRecording(group.width, group.height)
    try {
      background.draw(recording)
    } finally {
      node.endRecording()
    }
    canvas.drawRenderNode(node)
  }

  private fun reachesBars(group: ViewGroup, root: Root, left: Float, top: Float): Boolean {
    val size = group.verticalScrollbarWidth.toFloat()
    val right = left + group.width
    for (index in 0 until root.count) {
      val target = root.targets[index]
      if (target.bottom + SLOP_PX <= top || target.top - SLOP_PX >= top + group.height) continue
      if (target.left - SLOP_PX < left + size && target.right > left) return true
      if (target.right + SLOP_PX > right - size && target.left < right) return true
    }
    return false
  }

  private companion object {
    // Rows a list needs before leaving some out pays for replaying it.
    const val MIN_ROWS = 12

    // View groups opened per frame to look for a list.
    const val MAX_OPENED = 128

    // Frames before a list with too many views is looked at again.
    const val REST_FRAMES = 120L

    // How far outside its bounds a view may paint unnoticed, such as the shadow of a text.
    const val MARGIN_DP = 64f

    // How far a backdrop is recorded past its host, at most one px of the smallest one.
    const val SLOP_PX = 8f
  }
}

/** What moves a ScrollView, which only it and its parent know. Unreadable counts as moving. */
internal object ScrollInput {
  private val target = FieldReader(ViewGroup::class.java, "mFirstTouchTarget", Any::class.java) { e -> log("ViewGroup.mFirstTouchTarget", e) }
  private val scroller = FieldReader(ScrollView::class.java, "mScroller", OverScroller::class.java) { e -> log("ScrollView.mScroller", e) }

  /** Whether a finger may be on [view], from the gesture its parent is sending down. */
  fun mayTouch(view: View): Boolean {
    val parent = view.parent as? ViewGroup ?: return true
    return target.read(parent) != null || !target.available
  }

  /** Whether a fling may still be moving [view]. */
  fun mayFling(view: ScrollView): Boolean = scroller.read(view)?.isFinished != true

  private fun log(name: String, e: Throwable) {
    Log.w("RNBackdrop", "$name is not readable (${e.javaClass.simpleName}: ${e.message}), lists behind a blur draw in full")
  }
}

/** Draws a view's scrollbars through the protected View.onDrawScrollBars. */
internal object ScrollBars {
  private var failed = false
  private val method: Method? by lazy {
    try {
      View::class.java.getDeclaredMethod("onDrawScrollBars", Canvas::class.java).also { it.isAccessible = true }
    } catch (e: Exception) {
      fail(e)
      null
    }
  }

  val available: Boolean
    get() = method != null && !failed

  fun draw(view: View, canvas: Canvas): Boolean {
    val found = method ?: return false
    return try {
      found.invoke(view, canvas)
      true
    } catch (e: Exception) {
      fail(e)
      false
    }
  }

  private fun fail(e: Exception) {
    failed = true
    Log.w("RNBackdrop", "View.onDrawScrollBars is not usable (${e.javaClass.simpleName}: ${e.message})")
  }
}
