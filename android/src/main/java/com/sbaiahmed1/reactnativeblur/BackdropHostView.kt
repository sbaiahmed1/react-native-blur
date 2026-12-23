package com.sbaiahmed1.reactnativeblur

import com.facebook.react.uimanager.PointerEvents
import android.view.MotionEvent
import android.content.Context
import android.graphics.Canvas
import android.graphics.Outline
import android.graphics.Path
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import android.view.ViewOutlineProvider
import androidx.annotation.RequiresApi
import android.widget.FrameLayout

/** Base of the engine views: joins its [BackdropSource], owns the backdrop node and its effect, clips to the corners. */
abstract class BackdropHostView(context: Context) : FrameLayout(context), PointerEventsHost {
  override var pointerEvents: PointerEvents = PointerEvents.AUTO

  // Native touches follow pointerEvents too, as they do in a React Native view.
  override fun onInterceptTouchEvent(event: MotionEvent): Boolean =
    keepsTouchesFromChildren() || super.onInterceptTouchEvent(event)

  // A view that may take touches keeps them, as ReactViewGroup does, so a tap never falls through to a view under it.
  override fun onTouchEvent(event: MotionEvent): Boolean = takesTouches()
  internal abstract val downsample: Int
  /** True when a software capture of this host may skip frames, as glass does. */
  internal open val throttlesSoftwareCapture: Boolean get() = false
  internal abstract val effect: BackdropEffect
  protected abstract fun drawBackdrop(canvas: Canvas, node: RenderNode)
  protected abstract fun drawSoftwareFallback(canvas: Canvas)
  internal open val engineEnabled: Boolean
    get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
  internal open val nodeAtCaptureScale: Boolean
    get() = true
  /** False while the host draws no backdrop, so its source neither records nor captures for it. */
  internal open val wantsBackdrop: Boolean
    get() = true
  /** False keeps this kind of host off Android's own backdrop. */
  internal open val allowsPlatformBackdrop: Boolean
    get() = true
  /** True while the backdrop this host draws covers its whole rect, so a host nested in it can start its backdrop here. */
  internal open val opaqueBackdrop: Boolean
    get() = false

  private var source: BackdropSource? = null
  private var attachRunnable: Runnable? = null
  private var node: RenderNode? = null
  private var recordedKey: Any? = null
  private var recordedWidth = 0
  private var recordedHeight = 0
  private var effectDirty = true
  private var nodeDrawn = false
  private var drawnInSoftware = false
  private var drawnInHardware = false

  private var borderRadiusDp = 0f
  private var borderTopLeftRadiusDp = -1f
  private var borderTopRightRadiusDp = -1f
  private var borderBottomLeftRadiusDp = -1f
  private var borderBottomRightRadiusDp = -1f
  internal var cornerRadii = CornerRadii.Px(0f, 0f, 0f, 0f)
    private set
  protected var baseRadiusPx = 0f
    private set
  private val cornerPath = Path()
  private var cornerPathWidth = -1
  private var cornerPathHeight = -1

  internal val isBackdropVisible: Boolean
    get() = isAttachedToWindow && isShown && windowVisibility == VISIBLE && width > 0 && height > 0

  /** View px per px of the backdrop node, which the effect radius divides by. */
  internal val backdropScale: Int
    get() = source?.scale(this) ?: downsample

  /** True once the backdrop node holds a recording. */
  protected val hasRecordedBackdrop: Boolean
    get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && recordedKey != null && node?.hasDisplayList() == true

  /** True while Android blurs this host's backdrop itself. */
  internal val isPlatformBackdrop: Boolean
    get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && source is PlatformSource

  init {
    clipChildren = true
    clipToOutline = true
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (!engineEnabled) return
    // The parent chain up to the Screen is not settled at attach on a re-attach during navigation.
    val runnable = Runnable {
      attachRunnable = null
      source = BackdropSources.resolve(this)?.also { it.addHost(this) }
    }
    attachRunnable = runnable
    post(runnable)
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    cleanup()
  }

  open fun cleanup() {
    attachRunnable?.let { removeCallbacks(it) }
    attachRunnable = null
    source?.removeHost(this)
    source = null
    recordedKey = null
    nodeDrawn = false
    drawnInSoftware = false
    drawnInHardware = false
    if (engineEnabled) node?.discardDisplayList()
    // A host attached again may land on another source, which must not inherit this node's effect.
    node = null
    effectDirty = true
  }

  /** Leaves the current source for the one [BackdropSources] picks now, with a fresh node. */
  @RequiresApi(Build.VERSION_CODES.S)
  internal fun resolveSourceAgain() {
    val current = source ?: return
    if (!isAttachedToWindow) return
    current.removeHost(this)
    source = null
    recordedKey = null
    nodeDrawn = false
    node?.discardDisplayList()
    node = null
    source = BackdropSources.resolve(this)?.also { it.addHost(this) }
    markEffectDirty()
  }

  /** The effect is rebuilt at the next frame, for a prop or a size change. */
  fun markEffectDirty() {
    effectDirty = true
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    markEffectDirty()
  }

  /** Called by the source on every pre-draw: re-records the node when the source's content key or the size changed, or the node lost its content. */
  internal fun onBackdropFrame() {
    val currentSource = source ?: return
    if (width <= 0 || height <= 0 || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val key = currentSource.contentKey(this) ?: return
    val backdropNode = node ?: RenderNode("RNBackdrop").also { node = it }
    // While the host is out of the draw tree (display: none, or a parent that stopped drawing it), the
    // renderer can drop the node's content. The key and the size are the same when it comes back, so check the node too.
    val lostRecording = !backdropNode.hasDisplayList()
    val rerecord = key != recordedKey || width != recordedWidth || height != recordedHeight || lostRecording
    if (rerecord) {
      if (!currentSource.recordInto(backdropNode, this)) return
      if (lostRecording) {
        effectDirty = true
        // The view may have drawn only its tint while the node was empty, so it has to draw again.
        invalidate()
      }
      recordedKey = key
      recordedWidth = width
      recordedHeight = height
    }
    // Some API 31 builds key the filtered layer on the effect object only, so new content needs a new effect.
    if (effectDirty || (rerecord && Build.VERSION.SDK_INT == Build.VERSION_CODES.S)) {
      if (!currentSource.applyEffect(backdropNode, effect.create(this))) return
      effectDirty = false
    }
    // A view that only ever draws on a software canvas never draws the node, so asking for one more frame would loop on every vsync.
    if (!nodeDrawn && (drawnInHardware || !drawnInSoftware)) invalidate()
  }

  /** Draws this host's own backdrop layer into a nested host's backdrop. False before the node has content. */
  internal fun drawOwnBackdrop(canvas: Canvas): Boolean {
    if (!wantsBackdrop) {
      drawSoftwareFallback(canvas)
      return true
    }
    val backdropNode = node ?: return false
    if (!backdropNode.hasDisplayList()) return false
    drawBackdrop(canvas, backdropNode)
    return true
  }

  /** This host's look inside a backdrop that cannot afford its own backdrop: everything but the backdrop. */
  internal open fun drawFlat(canvas: Canvas) = drawSoftwareFallback(canvas)

  /** Clips [canvas] to non-uniform corners as this host's draw does, and returns the count to restore, or -1. */
  internal fun clipFlatCorners(canvas: Canvas): Int = clipCorners(canvas)

  override fun draw(canvas: Canvas) {
    if (SoftwareSource.isCapturing(this)) return
    val save = clipCorners(canvas)
    super.draw(canvas)
    if (save >= 0) canvas.restoreToCount(save)
  }

  override fun dispatchDraw(canvas: Canvas) {
    // A ViewGroup that paints nothing itself skips draw() and comes here directly, so the check is repeated.
    if (SoftwareSource.isCapturing(this)) return
    val save = clipCorners(canvas)
    drawContent(canvas)
    if (save >= 0) canvas.restoreToCount(save)
  }

  // A path outline clips only from API 33, so non-uniform corners also clip on the canvas.
  private fun clipCorners(canvas: Canvas): Int {
    if (cornerRadii.isUniform) return -1
    if (cornerPathWidth != width || cornerPathHeight != height) {
      cornerPath.rewind()
      addCornerPath(cornerPath, width, height)
      cornerPathWidth = width
      cornerPathHeight = height
    }
    val save = canvas.save()
    canvas.clipPath(cornerPath)
    return save
  }

  private fun addCornerPath(path: Path, w: Int, h: Int) {
    val radii = cornerRadii
    val corners = floatArrayOf(
      radii.topLeft, radii.topLeft,
      radii.topRight, radii.topRight,
      radii.bottomRight, radii.bottomRight,
      radii.bottomLeft, radii.bottomLeft
    )
    path.addRoundRect(0f, 0f, w.toFloat(), h.toFloat(), corners, Path.Direction.CW)
  }

  private fun drawContent(canvas: Canvas) {
    if (canvas.isHardwareAccelerated) drawnInHardware = true else drawnInSoftware = true
    val backdropNode = node
    if (
      engineEnabled && canvas.isHardwareAccelerated && backdropNode != null && recordedKey != null &&
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && backdropNode.hasDisplayList()
    ) {
      drawBackdrop(canvas, backdropNode)
      nodeDrawn = true
    } else {
      drawSoftwareFallback(canvas)
    }
    super.dispatchDraw(canvas)
  }

  fun setBorderRadius(radius: Float) {
    borderRadiusDp = radius
    updateCorners()
  }

  fun setBorderTopLeftRadius(radius: Float) {
    borderTopLeftRadiusDp = radius
    updateCorners()
  }

  fun setBorderTopRightRadius(radius: Float) {
    borderTopRightRadiusDp = radius
    updateCorners()
  }

  fun setBorderBottomLeftRadius(radius: Float) {
    borderBottomLeftRadiusDp = radius
    updateCorners()
  }

  fun setBorderBottomRightRadius(radius: Float) {
    borderBottomRightRadiusDp = radius
    updateCorners()
  }

  private fun updateCorners() {
    val density = resources.displayMetrics.density
    val radii = CornerRadii.resolve(
      borderRadiusDp,
      borderTopLeftRadiusDp,
      borderTopRightRadiusDp,
      borderBottomRightRadiusDp,
      borderBottomLeftRadiusDp,
      density
    )
    cornerRadii = radii
    cornerPathWidth = -1
    baseRadiusPx = borderRadiusDp * density
    outlineProvider = if (radii.isUniform) {
      object : ViewOutlineProvider() {
        override fun getOutline(view: View, outline: Outline) {
          outline.setRoundRect(0, 0, view.width, view.height, radii.topLeft)
        }
      }
    } else {
      object : ViewOutlineProvider() {
        override fun getOutline(view: View, outline: Outline) {
          val path = Path()
          addCornerPath(path, view.width, view.height)
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            outline.setPath(path)
          } else {
            @Suppress("DEPRECATION")
            outline.setConvexPath(path)
          }
        }
      }
    }
    clipToOutline = true
    invalidateOutline()
    markEffectDirty()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    // React Native sets the size.
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    // Yoga lays out the children.
  }
}
