package com.sbaiahmed1.reactnativeblur

import android.content.Context
import android.graphics.Canvas
import android.view.View
import android.widget.FrameLayout
import android.widget.ScrollView
import com.facebook.react.ReactRootView
import com.facebook.react.views.view.ReactViewGroup
import com.sbaiahmed1.reactnativeblur.PlainGroups.Kind
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PlainGroupsTest {
  private open class Container(context: Context) : FrameLayout(context)
  private class Nested(context: Context) : Container(context)
  private open class Painting(context: Context) : FrameLayout(context) {
    override fun dispatchDraw(canvas: Canvas) = super.dispatchDraw(canvas)
  }
  private class UnderPainting(context: Context) : Painting(context)
  private class ChildPainting(context: Context) : ReactViewGroup(context) {
    override fun drawChild(canvas: Canvas, child: View, drawingTime: Long) = super.drawChild(canvas, child, drawingTime)
  }
  private class PlainReact(context: Context) : ReactViewGroup(context)

  @Test fun aContainerThatDrawsNothingItselfIsPlain() {
    assertEquals(Kind.PLAIN, PlainGroups.kindOf(FrameLayout::class.java))
    assertEquals(Kind.PLAIN, PlainGroups.kindOf(Container::class.java))
    assertEquals(Kind.PLAIN, PlainGroups.kindOf(Nested::class.java))
    assertEquals(Kind.PLAIN, PlainGroups.kindOf(PlainReact::class.java))
    assertEquals(Kind.PLAIN, PlainGroups.kindOf(ReactRootView::class.java))
  }

  @Test fun aContainerThatDrawsItselfIsNot() {
    assertEquals(Kind.OTHER, PlainGroups.kindOf(Painting::class.java))
    assertEquals(Kind.OTHER, PlainGroups.kindOf(UnderPainting::class.java))
    assertEquals(Kind.OTHER, PlainGroups.kindOf(ChildPainting::class.java))
  }

  @Test fun aFrameworkViewThatIsNotKnownIsNot() {
    assertEquals(Kind.OTHER, PlainGroups.kindOf(ScrollView::class.java))
    assertEquals(Kind.OTHER, PlainGroups.kindOf(View::class.java))
  }

  @Test fun theContainersMatchedByNameKeepTheirNamesInAReleaseBuild() {
    val rules = File("consumer-rules.pro").readText()
    val others = PlainGroups.NAMED.keys.filterNot { it.startsWith("com.android.") }
    assertEquals(3, others.size)
    for (name in others) assertTrue(name, rules.contains("-keepnames class $name\n"))
  }

  @Test fun theContainersMatchedByNameKeepTheirRules() {
    assertEquals(
      mapOf(
        "com.android.internal.policy.DecorView" to Kind.WINDOW,
        "com.swmansion.rnscreens.ScreenStack" to Kind.ONE_CHILD,
        "androidx.fragment.app.FragmentContainerView" to Kind.ONE_CHILD,
        "androidx.coordinatorlayout.widget.CoordinatorLayout" to Kind.COORDINATOR
      ),
      PlainGroups.NAMED
    )
  }
}
