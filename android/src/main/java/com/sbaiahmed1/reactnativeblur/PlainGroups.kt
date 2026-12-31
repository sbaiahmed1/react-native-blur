package com.sbaiahmed1.reactnativeblur

import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.RelativeLayout
import com.facebook.react.ReactRootView
import com.facebook.react.views.scroll.ReactScrollView
import com.facebook.react.views.swiperefresh.ReactSwipeRefreshLayout
import com.facebook.react.views.view.ReactViewGroup

/** Tells which view groups draw nothing but their background and children, so a copy of them can leave children out. */
internal object PlainGroups {
  enum class Kind { PLAIN, WINDOW, ONE_CHILD, COORDINATOR, OTHER }

  private val DRAW_METHODS = setOf("draw", "onDraw", "dispatchDraw", "drawChild", "onDrawForeground")
  private val PLAIN = setOf<Class<*>>(
    ViewGroup::class.java, FrameLayout::class.java, LinearLayout::class.java, RelativeLayout::class.java,
    ReactRootView::class.java, ReactViewGroup::class.java, ReactScrollView::class.java, ReactSwipeRefreshLayout::class.java
  )

  // Matched by name because none of them is a dependency. consumer-rules.pro keeps these names under R8.
  val NAMED = mapOf(
    "com.android.internal.policy.DecorView" to Kind.WINDOW,
    // Both change the order of their children, which shows with more than one only.
    "com.swmansion.rnscreens.ScreenStack" to Kind.ONE_CHILD,
    "androidx.fragment.app.FragmentContainerView" to Kind.ONE_CHILD,
    "androidx.coordinatorlayout.widget.CoordinatorLayout" to Kind.COORDINATOR
  )
  private val kinds = HashMap<Class<*>, Kind>()

  // The children a transition still draws after they were removed.
  private val removed = FieldReader(ViewGroup::class.java, "mDisappearingChildren", ArrayList::class.java, warn("ViewGroup.mDisappearingChildren"))

  // The views a transition draws in the group without adding them as children.
  private val transientCount = MethodReader(warn("ViewGroup.getTransientViewCount")) { ViewGroup::class.java.getMethod("getTransientViewCount") }

  // Read by name too, and kept by consumer-rules.pro.
  private val behaviorOf = MethodReader(warn("CoordinatorLayout.LayoutParams.getBehavior")) { it.javaClass.getMethod("getBehavior") }
  private val scrimOpacity = HashMap<Class<*>, MethodReader>()

  fun isPlain(group: ViewGroup): Boolean {
    if (group is LinearLayout && group.showDividers != LinearLayout.SHOW_DIVIDER_NONE) return false
    val kind = kindOf(group.javaClass)
    if (kind == Kind.OTHER || !removed.read(group).isNullOrEmpty() || !removed.available) return false
    if (transientCount.call(group) != 0) return false
    return when (kind) {
      Kind.PLAIN -> true
      // Without a background it fills what its content leaves open with a color of its own.
      Kind.WINDOW -> group.background != null
      Kind.ONE_CHILD -> (0 until group.childCount).count { isDrawnByParent(group.getChildAt(it)) } <= 1
      // It paints the status bar only when it fits the system windows.
      Kind.COORDINATOR -> !group.fitsSystemWindows && (0 until group.childCount).none { mayHaveScrim(group, group.getChildAt(it)) }
      Kind.OTHER -> false
    }
  }

  private fun warn(name: String): (Throwable) -> Unit = { e ->
    Log.w("RNBackdrop", "$name is not readable (${e.javaClass.simpleName}: ${e.message}), lists behind a Modal draw in full")
  }

  // A behavior can make the layout draw a color under its child.
  private fun mayHaveScrim(group: ViewGroup, child: View): Boolean {
    val behavior = behaviorOf.call(child.layoutParams) ?: return behaviorOf.failed
    val reader = scrimOpacity.getOrPut(behavior.javaClass) {
      MethodReader(warn("CoordinatorLayout.Behavior.getScrimOpacity")) {
        behavior.javaClass.methods.first { m -> m.name == "getScrimOpacity" && m.parameterTypes.size == 2 && m.parameterTypes[1].isAssignableFrom(View::class.java) }
      }
    }
    return reader.call(behavior, group, child) != 0f
  }

  /** What [type] draws, from the first class up that is known, as long as none below it draws anything itself. */
  fun kindOf(type: Class<*>): Kind = kinds.getOrPut(type) {
    var current: Class<*>? = type
    while (current != null && current != View::class.java) {
      if (current in PLAIN) return@getOrPut Kind.PLAIN
      NAMED[current.name]?.let { return@getOrPut it }
      if (drawsItself(current)) return@getOrPut Kind.OTHER
      current = current.superclass
    }
    Kind.OTHER
  }

  // The framework hides methods of its own classes, so one that is not known counts as drawing.
  private fun drawsItself(type: Class<*>): Boolean {
    if (type.name.startsWith("android.") || type.name.startsWith("com.android.")) return true
    return try {
      type.declaredMethods.any { it.name in DRAW_METHODS }
    } catch (e: LinkageError) {
      true
    }
  }
}
