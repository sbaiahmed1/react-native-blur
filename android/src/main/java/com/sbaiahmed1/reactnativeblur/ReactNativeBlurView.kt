package com.sbaiahmed1.reactnativeblur

import com.facebook.react.uimanager.PointerEvents
import android.view.MotionEvent
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Path
import android.os.Build
import android.util.AttributeSet
import android.util.Log
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.ViewTreeObserver
import com.qmdeve.blurview.widget.BlurViewGroup
import com.qmdeve.blurview.base.BaseBlurViewGroup

import android.view.View.MeasureSpec

/**
 * Android implementation of React Native BlurView component.
 * Provides cross-platform blur effects using the QmBlurView library.
 *
 * QmBlurView is a high-performance blur library that uses native blur algorithms
 * implemented with underlying Native calls for optimal performance.
 *
 * Uses reflection to redirect the blur capture root from the activity decor view
 * to the nearest react-native-screens Screen ancestor, preventing flickering and
 * wrong frame capture during navigation transitions.
 */
class ReactNativeBlurView : BlurViewGroup, BlurViewProps, PointerEventsHost {
  override var pointerEvents: PointerEvents = PointerEvents.AUTO

  // Native touches follow pointerEvents too, as they do in a React Native view.
  override fun onInterceptTouchEvent(event: MotionEvent): Boolean =
    keepsTouchesFromChildren() || super.onInterceptTouchEvent(event)

  // A view that may take touches keeps them, as ReactViewGroup does, so a tap never falls through to a view under it.
  override fun onTouchEvent(event: MotionEvent): Boolean = takesTouches()
  private var currentBlurRadius = DEFAULT_BLUR_RADIUS
  private var currentOverlayColor = Color.TRANSPARENT
  private var currentAmount = BlurRadius.DEFAULT_AMOUNT
  private var materialTint: Int? = null
  private var materialSaturation = -1f
  private var materialRadius = -1f
  private var androidFallback: Int? = null
  // The color drawn instead of the blur, or null while the blur draws.
  private var activeFallback: Int? = null
  private val fallbackPaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val fallbackPath = Path()
  private var currentDownsampleFactor = DownsampleFactor.DEFAULT
  private var borderRadius = 0f
  private var borderTopLeftRadius = -1f
  private var borderTopRightRadius = -1f
  private var borderBottomLeftRadius = -1f
  private var borderBottomRightRadius = -1f
  private var glassTintColor: Int = Color.TRANSPARENT
  private var glassOpacity: Float = 1.0f
  private var viewType: String = "blur"
  private var glassType: String = "clear"
  private var currentBlurType: String = "xlight"
  private var isBlurInitialized: Boolean = false
  private var initRunnable: Runnable? = null
  // Guarded replacement for QmBlurView's pre-draw listener on the swapped
  // capture root (see swapBlurRootToScreenAncestor). Tracked so cleanup() can
  // unregister it: QmBlurView only knows the original listener.
  private var captureGuard: CaptureAnimationGuard? = null
  // Set only inside a Modal: redraws this view when the window behind the dialog draws.
  private var behindWindowInvalidator: BehindWindowInvalidator? = null

  companion object {
    private const val TAG = "ReactNativeBlurView"
    private const val MAX_BLUR_RADIUS = 100f
    private const val DEFAULT_BLUR_RADIUS = 10f
    // Box blur passes over the downsampled capture.
    private const val BLUR_ROUNDS = 5
    private const val DEBUG = false

    private const val MIN_BLUR_AMOUNT = 0f
    private const val MAX_BLUR_AMOUNT = 100f

    private fun logDebug(message: String) {
      if (DEBUG) {
        Log.d(TAG, message)
      }
    }

    private fun logWarning(message: String) {
      Log.w(TAG, message)
    }

    private fun logError(message: String, throwable: Throwable? = null) {
      Log.e(TAG, message, throwable)
    }

    private fun mapBlurAmountToRadius(amount: Float): Float {
      val clampedAmount = amount.coerceIn(MIN_BLUR_AMOUNT, MAX_BLUR_AMOUNT)
      return (clampedAmount / MAX_BLUR_AMOUNT) * MAX_BLUR_RADIUS
    }
  }

  constructor(context: Context?) : super(context, null) {
    setupView()
  }

  constructor(context: Context?, attrs: AttributeSet?) : super(context, attrs) {
    setupView()
  }

  private fun setupView() {
    super.setBackgroundColor(currentOverlayColor)
    clipChildren = true
    clipToOutline = true
    blurRounds = BLUR_ROUNDS
    super.setDownsampleFactor(currentDownsampleFactor)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()

    if (isBlurInitialized) return

    // super.onAttachedToWindow() registered QmBlurView's unguarded listener on
    // the activity decor view, and a pre-draw can run before the posted swap
    // below. Guard the current root right away so that window cannot capture
    // mid-transition either (react-native-blur#167).
    installGuardOnCurrentCaptureRoot()

    // Defer the root swap and blur init to the next frame rather than running
    // them synchronously here. On a re-attach during navigation (react-native
    // -screens detaches inactive screens), the parent chain up to the Screen
    // ancestor and the QmBlurView library's own decor-view registration are
    // not always settled at onAttachedToWindow time, so a synchronous swap
    // could miss the Screen root and fall back to whole-screen blur. Posting
    // lets both settle first, matching ReactNativeProgressiveBlurView. The
    // runnable is tracked so cleanup() can cancel it if the view detaches
    // again before it runs.
    val runnable = Runnable {
      initRunnable = null
      swapBlurRootToScreenAncestor()
      initializeBlur()
    }
    initRunnable = runnable
    post(runnable)
  }

  /**
   * Replaces QmBlurView's original pre-draw listener on its current capture
   * root (the activity decor view right after attach) with a
   * CaptureAnimationGuard. swapBlurRootToScreenAncestor later moves the guard
   * to the Screen root; if no such root exists the guard stays here.
   */
  private fun installGuardOnCurrentCaptureRoot() {
    try {
      val blurViewGroupClass = BlurViewGroup::class.java
      val baseField = blurViewGroupClass.getDeclaredField("mBaseBlurViewGroup")
      baseField.isAccessible = true
      val baseBlurViewGroup = baseField.get(this) ?: return

      val baseClass = BaseBlurViewGroup::class.java

      val decorViewField = baseClass.getDeclaredField("mDecorView")
      decorViewField.isAccessible = true
      val captureRoot = decorViewField.get(baseBlurViewGroup) as? View ?: return

      val preDrawListenerField = baseClass.getDeclaredField("preDrawListener")
      preDrawListenerField.isAccessible = true
      val preDrawListener =
        preDrawListenerField.get(baseBlurViewGroup) as? ViewTreeObserver.OnPreDrawListener ?: return

      captureRoot.viewTreeObserver.removeOnPreDrawListener(preDrawListener)
      captureGuard?.remove()
      captureGuard = CaptureAnimationGuard.install(captureRoot, preDrawListener, this, TAG)
    } catch (e: NoSuchFieldException) {
      logWarning("Reflection failed - QmBlurView field not found: ${e.message}. Capture stays unguarded until the root swap.")
    } catch (e: Exception) {
      logWarning("Failed to guard initial capture root: ${e.message}. Capture stays unguarded until the root swap.")
    }
  }

  private fun swapBlurRootToScreenAncestor() {
    val screenRoot = CaptureRoots.resolve(this)

    try {
      val blurViewGroupClass = BlurViewGroup::class.java
      val baseField = blurViewGroupClass.getDeclaredField("mBaseBlurViewGroup")
      baseField.isAccessible = true
      val baseBlurViewGroup = baseField.get(this) ?: return

      val baseClass = BaseBlurViewGroup::class.java

      val decorViewField = baseClass.getDeclaredField("mDecorView")
      decorViewField.isAccessible = true
      val oldDecorView = decorViewField.get(baseBlurViewGroup) as? View

      val preDrawListenerField = baseClass.getDeclaredField("preDrawListener")
      preDrawListenerField.isAccessible = true
      val preDrawListener = preDrawListenerField.get(baseBlurViewGroup) as? ViewTreeObserver.OnPreDrawListener

      // Inside a Modal no Screen or ReactRootView is an ancestor: the modal
      // renders into its own Dialog window, which the activity decor view
      // never contains (react-native-blur#133). Capture both windows instead,
      // and listen for pre-draws on the dialog window, the one that holds
      // this view.
      val windowRoot = if (screenRoot == null) WindowCaptureRoot.forHost(this, oldDecorView) else null
      val newRoot: View = screenRoot ?: windowRoot ?: return
      val listenerRoot: View = if (windowRoot != null) rootView else newRoot

      if (oldDecorView == null) {
        logWarning("swapBlurRootToScreenAncestor: oldDecorView is null, skipping swap – falling back to decor view")
      }
      if (preDrawListener == null) {
        logWarning("swapBlurRootToScreenAncestor: preDrawListener is null, skipping swap – falling back to decor view")
      }

      if (preDrawListener != null && oldDecorView != null) {
        try {
          oldDecorView.viewTreeObserver.removeOnPreDrawListener(preDrawListener)
        } catch (e: Exception) {
          logDebug("Could not remove old pre-draw listener: ${e.message}")
        }

        decorViewField.set(baseBlurViewGroup, newRoot)

        // Register only the guard, which delegates to QmBlurView's listener
        // when it is safe to capture (react-native-blur#167). Adding the
        // original listener too would still capture unguarded, and twice per
        // frame. Drop any previous guard first (the one installed on the
        // decor view at attach, or one from a repeated swap) so none leaks on
        // the old root.
        captureGuard?.remove()
        captureGuard = CaptureAnimationGuard.install(
          listenerRoot,
          preDrawListener,
          this,
          TAG,
          animationRoots = windowRoot?.layers ?: listOf(listenerRoot)
        )
        behindWindowInvalidator?.remove()
        behindWindowInvalidator =
          if (windowRoot != null) BehindWindowInvalidator.install(oldDecorView, this) else null

        // In a Modal a true value makes QmBlurView invalidate itself on every pre-draw of the dialog.
        val differentRootField = baseClass.getDeclaredField("mDifferentRoot")
        differentRootField.isAccessible = true
        differentRootField.setBoolean(baseBlurViewGroup, windowRoot == null && newRoot.rootView != this.rootView)

        val forceRedrawField = baseClass.getDeclaredField("mForceRedraw")
        forceRedrawField.isAccessible = true
        forceRedrawField.setBoolean(baseBlurViewGroup, true)

        logDebug("Swapped blur root to: ${newRoot.javaClass.simpleName} (was: ${oldDecorView.javaClass.simpleName})")
      }
    } catch (e: NoSuchFieldException) {
      logWarning("Reflection failed - QmBlurView field not found: ${e.message}. Falling back to decor view.")
    } catch (e: Exception) {
      logWarning("Failed to swap blur root: ${e.message}. Falling back to decor view.")
    }
  }

  private fun initializeBlur() {
    if (isBlurInitialized) return

    try {
      super.setBlurRadius(currentBlurRadius)
      super.setOverlayColor(currentOverlayColor)
      updateCornerRadius()
      isBlurInitialized = true

      logDebug("QmBlurView initialized with blurRadius: $currentBlurRadius, overlayColor: $currentOverlayColor")
    } catch (e: Exception) {
      logError("Failed to initialize blur view: ${e.message}", e)
    }
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    cleanup()
  }

  override fun cleanup() {
    isBlurInitialized = false
    initRunnable?.let { removeCallbacks(it) }
    initRunnable = null
    captureGuard?.remove()
    captureGuard = null
    behindWindowInvalidator?.remove()
    behindWindowInvalidator = null
    logDebug("View cleaned up")
  }

  override fun setBlurAmount(amount: Float) {
    currentAmount = amount
    applyMaterial()
    logDebug("setBlurAmount: $amount -> $currentBlurRadius")
  }

  override fun setMaterialTint(color: Int?) {
    materialTint = color
    applyMaterial()
  }

  override fun setMaterialSaturation(saturation: Float) {
    materialSaturation = saturation
    applyMaterial()
  }

  override fun setMaterialRadius(radiusDp: Float) {
    materialRadius = radiusDp
    applyMaterial()
  }

  override fun setAndroidFallback(color: Int?) {
    androidFallback = color
    applyMaterial()
  }

  // QmBlurView has no saturation hook, so a material draws its radius and tint only.
  private fun applyMaterial() {
    val spec = MaterialMath.drawSpec(
      currentAmount, materialRadius, materialTint, materialSaturation, resources.displayMetrics.density, currentBlurType
    )
    // Android never blurs these versions itself, so the color always replaces the blur. At radius 0 QmBlurView captures nothing.
    val fallback = if (spec.sigmaPx > 0f) androidFallback else null
    if (fallback != activeFallback) {
      activeFallback = fallback
      invalidate()
    }
    val amount = if (materialRadius >= 0f) MaterialMath.legacyAmount(spec.sigmaPx) else currentAmount
    currentBlurRadius = if (fallback != null) 0f else mapBlurAmountToRadius(amount)
    val color = if (fallback != null) Color.TRANSPARENT else spec.overlayColor
    try {
      super.setBlurRadius(currentBlurRadius)
      if (color != currentOverlayColor) {
        currentOverlayColor = color
        if (viewType != "liquidGlass") {
          super.setBackgroundColor(currentOverlayColor)
          super.setOverlayColor(currentOverlayColor)
        }
      }
    } catch (e: Exception) {
      logError("Failed to apply the material: ${e.message}", e)
    }
  }

  // Below Android 13 a path outline does not clip, so the color draws its own corners, as QmBlurView does for the blur.
  override fun drawBlurLayer(canvas: Canvas, width: Int, height: Int, rounded: Boolean, preview: Boolean) {
    val fallback = activeFallback
    if (fallback == null) {
      super.drawBlurLayer(canvas, width, height, rounded, preview)
      return
    }
    val corners = floatArrayOf(
      topLeftCornerRadius, topLeftCornerRadius,
      topRightCornerRadius, topRightCornerRadius,
      bottomRightCornerRadius, bottomRightCornerRadius,
      bottomLeftCornerRadius, bottomLeftCornerRadius
    )
    fallbackPath.rewind()
    fallbackPath.addRoundRect(0f, 0f, width.toFloat(), height.toFloat(), corners, Path.Direction.CW)
    fallbackPaint.color = fallback
    canvas.drawPath(fallbackPath, fallbackPaint)
  }

  override fun setDownsample(factor: Float) {
    val downsampleFactor = DownsampleFactor.clamp(factor)
    currentDownsampleFactor = downsampleFactor
    logDebug("setDownsample: $factor -> $downsampleFactor")

    try {
      // QmBlurView reallocates the capture bitmap and redraws on its next pre-draw.
      super.setDownsampleFactor(downsampleFactor)
    } catch (e: Exception) {
      logError("Failed to set downsample factor: ${e.message}", e)
    }
  }

  /**
   * Set the blur type which determines the overlay color.
   * @param type The blur type string (case-insensitive)
   */
  override fun setBlurType(type: String) {
    currentBlurType = type
    applyMaterial()
    logDebug("setBlurType: $type -> $currentOverlayColor")
  }

  /**
   * Set the glass tint color for liquid glass effect.
   * @param color React Native color int, or null to clear
   */
  fun setGlassTintColor(color: Int?) {
    glassTintColor = color ?: Color.TRANSPARENT
    logDebug("setGlassTintColor: $glassTintColor")
    updateGlassEffect()
  }

  fun setGlassOpacity(opacity: Float) {
    glassOpacity = opacity.coerceIn(0.0f, 1.0f)
    logDebug("setGlassOpacity: $opacity")
    updateGlassEffect()
  }

  fun setType(type: String) {
    viewType = type
    logDebug("setType: $type")
    updateViewType()
  }

  fun setIsInteractive(isInteractive: Boolean) {
    logDebug("setType: $isInteractive")
  }

  fun setGlassType(type: String) {
    glassType = type
    logDebug("setGlassType: $type")
    updateGlassEffect()
  }

  private fun updateGlassEffect() {
    if (viewType == "liquidGlass") {
      try {
        val glassColor = Color.argb(
          (glassOpacity * 255).toInt(),
          Color.red(glassTintColor),
          Color.green(glassTintColor),
          Color.blue(glassTintColor)
        )
        super.setOverlayColor(glassColor)
        logDebug("Applied glass effect: color=$glassColor, opacity=$glassOpacity")
      } catch (e: Exception) {
        logError("Failed to update glass effect: ${e.message}", e)
      }
    }
  }

  private fun updateViewType() {
    when (viewType) {
      "liquidGlass" -> {
        updateGlassEffect()
      }
      "blur" -> {
        try {
          super.setBackgroundColor(currentOverlayColor)
          super.setOverlayColor(currentOverlayColor)
        } catch (e: Exception) {
          logError("Failed to restore blur overlay: ${e.message}", e)
        }
      }
    }
  }

  override fun setBorderRadius(radius: Float) {
    borderRadius = radius
    logDebug("setBorderRadius: $radius dp")
    updateCornerRadius()
  }

  override fun setBorderTopLeftRadius(radius: Float) {
    borderTopLeftRadius = radius
    logDebug("setBorderTopLeftRadius: $radius dp")
    updateCornerRadius()
  }

  override fun setBorderTopRightRadius(radius: Float) {
    borderTopRightRadius = radius
    logDebug("setBorderTopRightRadius: $radius dp")
    updateCornerRadius()
  }

  override fun setBorderBottomLeftRadius(radius: Float) {
    borderBottomLeftRadius = radius
    logDebug("setBorderBottomLeftRadius: $radius dp")
    updateCornerRadius()
  }

  override fun setBorderBottomRightRadius(radius: Float) {
    borderBottomRightRadius = radius
    logDebug("setBorderBottomRightRadius: $radius dp")
    updateCornerRadius()
  }

  private fun convertDpToPx(dp: Float): Float {
    val displayMetrics = context.resources.displayMetrics
    return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dp, displayMetrics)
  }

  private fun updateCornerRadius() {
    try {
      // Unset per-corner radii use the sentinel -1f (see the field defaults), so
      // test >= 0: an explicit 0 must override the base radius to square that
      // corner, only a negative sentinel falls back to baseRadius.
      val baseRadius = convertDpToPx(borderRadius)
      val topLeft = if (borderTopLeftRadius >= 0) convertDpToPx(borderTopLeftRadius) else baseRadius
      val topRight = if (borderTopRightRadius >= 0) convertDpToPx(borderTopRightRadius) else baseRadius
      val bottomLeft = if (borderBottomLeftRadius >= 0) convertDpToPx(borderBottomLeftRadius) else baseRadius
      val bottomRight = if (borderBottomRightRadius >= 0) convertDpToPx(borderBottomRightRadius) else baseRadius

      // QmBlurView's uniform setter resets all four individual radii.
      super.setCornerRadius(baseRadius)
      super.setTopLeftCornerRadius(topLeft)
      super.setTopRightCornerRadius(topRight)
      super.setBottomLeftCornerRadius(bottomLeft)
      super.setBottomRightCornerRadius(bottomRight)

      val isUniform = topLeft == topRight && topRight == bottomLeft && bottomLeft == bottomRight

      if (isUniform) {
        outlineProvider = object : ViewOutlineProvider() {
          override fun getOutline(view: View, outline: Outline?) {
            outline?.setRoundRect(0, 0, view.width, view.height, topLeft)
          }
        }
      } else {
        outlineProvider = object : ViewOutlineProvider() {
          override fun getOutline(view: View, outline: Outline?) {
            val path = Path()
            val radii = floatArrayOf(
              topLeft,
              topLeft,
              topRight,
              topRight,
              bottomRight,
              bottomRight,
              bottomLeft,
              bottomLeft
            )
            path.addRoundRect(0f, 0f, view.width.toFloat(), view.height.toFloat(), radii, Path.Direction.CW)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
              outline?.setPath(path)
            } else {
              @Suppress("DEPRECATION")
              outline?.setConvexPath(path)
            }
          }
        }
      }

      clipToOutline = true
      logDebug("Updated corner radius: topLeft=$topLeft, topRight=$topRight, bottomLeft=$bottomLeft, bottomRight=$bottomRight (px)")
    } catch (e: Exception) {
      logError("Failed to update corner radius: ${e.message}", e)
    }
  }

  override fun generateDefaultLayoutParams(): BlurViewGroup.LayoutParams {
    return BlurViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
  }

  override fun generateLayoutParams(attrs: AttributeSet?): BlurViewGroup.LayoutParams {
    return BlurViewGroup.LayoutParams(context, attrs)
  }

  override fun generateLayoutParams(p: ViewGroup.LayoutParams?): ViewGroup.LayoutParams {
    return ViewGroup.MarginLayoutParams(p)
  }

  override fun checkLayoutParams(p: ViewGroup.LayoutParams?): Boolean {
    return p is ViewGroup.MarginLayoutParams
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    // Trust React Native to provide correct dimensions
    setMeasuredDimension(
      MeasureSpec.getSize(widthMeasureSpec),
      MeasureSpec.getSize(heightMeasureSpec)
    )
  }

  /**
   * Override onLayout to properly position children according to React Native's Yoga layout.
   */
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    // No-op: Layout is handled by React Native's UIManager.
  }
}
