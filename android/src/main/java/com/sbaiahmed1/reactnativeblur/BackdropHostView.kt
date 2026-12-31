package com.sbaiahmed1.reactnativeblur

import com.facebook.react.uimanager.PointerEvents
import android.view.MotionEvent
import android.content.Context
import android.graphics.Canvas
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RenderEffect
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
  /** False when the props ask for no blur at all, such as blurAmount 0, so there is nothing for a fallback color to replace. */
  protected abstract val wantsBlur: Boolean
  /** False keeps this kind of host off Android's own backdrop. */
  internal open val allowsPlatformBackdrop: Boolean
    get() = true
  /** True while the backdrop this host draws covers its whole rect, so a host nested in it can start its backdrop here. */
  internal open val opaqueBackdrop: Boolean
    get() = false

  private var source: BackdropSource? = null
  private var sourceResolved = false
  private var androidFallback: Int? = null
  private val fallbackPaint = Paint()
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
  private var turnedFace: TurnedFace? = null
  /** Whether the matrix of this host turns it on screen. */
  protected var turned = false
    private set
  private val cornerPath = Path()
  private var cornerPathWidth = -1
  private var cornerPathHeight = -1

  internal val isBackdropVisible: Boolean
    get() = isAttachedToWindow && isShown && windowVisibility == VISIBLE && width > 0 && height > 0

  /** View px per px of the backdrop node, which the effect radius divides by. */
  internal val backdropScale: Int
    get() = source?.scale(this) ?: downsample

  /** True while the source has already blurred the content this host's effect gets. */
  protected val isContentBlurred: Boolean
    get() = source?.blursContent(this) == true

  /** View px per px of the content a blurring source hands to this host's effect. */
  internal open val contentScale: Int
    get() = downsample

  /** How many places of this host draw its backdrop node. */
  internal open val backdropPlaces: Int
    get() = 1

  /** The view px blur radius of a glass host that can share its capture and blur with others, or null. */
  internal open val sharedBlurRadius: Float?
    get() = null

  /** What a progressive blur draws its bands from when they are blurred together with those of others, or null. */
  internal open val fadeParts: FadeParts?
    get() = null

  /** Where the blurred [fadeParts] are in what the source hands this host, or null while it hands over the plain backdrop. */
  internal var fadeOrigins: IntArray? = null

  /** The source draws this host with a new node, which gets the effect on this frame. */
  internal fun renewEffect() {
    effectDirty = true
  }

  /** True once the backdrop node holds a recording. */
  protected val hasRecordedBackdrop: Boolean
    get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && recordedKey != null && node?.hasDisplayList() == true

  /** True while Android blurs this host's backdrop itself. */
  internal val isPlatformBackdrop: Boolean
    get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && source is PlatformSource

  internal val hasFallbackColor: Boolean
    get() = androidFallback != null

  /** The color to draw on [canvas] instead of the blur and its tint, or null while they draw. */
  private fun activeFallback(canvas: Canvas): Int? {
    val color = androidFallback ?: return null
    val draws = BackdropSources.drawsFallback(wantsBlur, canvas.isHardwareAccelerated, isPlatformBackdrop) {
      !sourceResolved && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && BackdropSources.canUsePlatform(this)
    }
    return if (draws) color else null
  }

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
      pickSource()
    }
    attachRunnable = runnable
    post(runnable)
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    cleanup()
  }

  private fun pickSource() {
    source = BackdropSources.resolve(this)?.also { it.addHost(this) }
    sourceResolved = true
    if (hasFallbackColor) invalidate()
  }

  open fun cleanup() {
    attachRunnable?.let { removeCallbacks(it) }
    attachRunnable = null
    source?.removeHost(this)
    source = null
    sourceResolved = false
    recordedKey = null
    nodeDrawn = false
    drawnInSoftware = false
    drawnInHardware = false
    if (engineEnabled) node?.discardDisplayList()
    // A host attached again may land on another source, which must not inherit this node's effect.
    node = null
    setTurned(false)
    effectDirty = true
  }

  /** Leaves the current source for the one [BackdropSources] picks now, with a fresh node. */
  @RequiresApi(Build.VERSION_CODES.S)
  internal fun resolveSourceAgain() {
    if (!sourceResolved || !isAttachedToWindow) return
    source?.removeHost(this)
    source = null
    fadeOrigins = null
    recordedKey = null
    nodeDrawn = false
    node?.discardDisplayList()
    node = null
    setTurned(false)
    pickSource()
    markEffectDirty()
  }

  /** Called before the draw with whether the matrix of this host turns it on screen. */
  internal fun setTurned(turns: Boolean) {
    if (turned != turns) invalidate()
    turned = turns
    updateCornerClip()
  }

  private fun updateCornerClip() {
    val apart = turned && cornerRadii.isUniform && cornerRadii.topLeft > 0f && background == null && foreground == null
    if (apart != clipToOutline) return
    clipToOutline = !apart
    if (!apart && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      turnedFace?.discard()
      turnedFace = null
    }
    invalidate()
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
      if (!currentSource.applyEffect(backdropNode, effect.create(this), this)) return
      effectDirty = false
    }
    // A view that only ever draws on a software canvas never draws the node, so asking for one more frame would loop on every vsync.
    if (!nodeDrawn && (drawnInHardware || !drawnInSoftware)) invalidate()
  }

  /** Draws this host's own backdrop layer into a nested host's backdrop. False before the node has content. */
  internal fun drawOwnBackdrop(canvas: Canvas): Boolean {
    if (activeFallback(canvas) != null || !wantsBackdrop) {
      drawWithoutBackdrop(canvas)
      return true
    }
    val backdropNode = node ?: return false
    if (!backdropNode.hasDisplayList()) return false
    drawBackdrop(canvas, backdropNode)
    return true
  }

  /** This host's look inside a backdrop that cannot afford its own backdrop: everything but the backdrop. */
  internal fun drawFlat(canvas: Canvas) {
    if (!drawActiveFallback(canvas)) drawFlatMaterial(canvas)
  }

  protected open fun drawFlatMaterial(canvas: Canvas) = drawSoftwareFallback(canvas)

  private fun drawWithoutBackdrop(canvas: Canvas) {
    if (!drawActiveFallback(canvas)) drawSoftwareFallback(canvas)
  }

  /** Draws the fallback color if it is in use now, and returns whether it did. */
  private fun drawActiveFallback(canvas: Canvas): Boolean {
    val color = activeFallback(canvas) ?: return false
    drawFallbackColor(canvas, color)
    return true
  }

  protected open fun drawFallbackColor(canvas: Canvas, color: Int) {
    fallbackPaint.color = color
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), fallbackPaint)
  }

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
    if (canvas.isHardwareAccelerated) source?.onHostDraw(this)
    if (drawTurned(canvas)) return
    val save = clipCorners(canvas)
    drawContent(canvas)
    super.dispatchDraw(canvas)
    if (save >= 0) canvas.restoreToCount(save)
  }

  private fun drawTurned(canvas: Canvas): Boolean {
    if (clipToOutline || !canvas.isHardwareAccelerated || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
    val face = turnedFace ?: TurnedFace().also { turnedFace = it }
    face.draw(canvas, width, height, cornerRadii.topLeft) { drawContent(it) }
    // Skia needs no mask for a child that lies inside the corners.
    val save = clipCorners(canvas)
    super.dispatchDraw(canvas)
    if (save >= 0) canvas.restoreToCount(save)
    return true
  }

  // A path outline clips only from API 33, and no outline clips a software canvas, so those cases clip on the canvas.
  private fun clipCorners(canvas: Canvas): Int {
    if (clipToOutline && cornerRadii.isUniform && canvas.isHardwareAccelerated) return -1
    updateCornerPath()
    val save = canvas.save()
    canvas.clipPath(cornerPath)
    return save
  }

  private fun updateCornerPath() {
    if (cornerPathWidth != width || cornerPathHeight != height) {
      cornerPath.rewind()
      addCornerPath(cornerPath, width, height)
      cornerPathWidth = width
      cornerPathHeight = height
    }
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
      drawWithoutBackdrop(canvas)
    }
  }

  /** The color to draw where Android does not blur this view itself, or null to keep the library's own blur there. */
  fun setAndroidFallback(color: Int?) {
    if (color == androidFallback) return
    val sourceChanges = (color == null) != (androidFallback == null)
    androidFallback = color
    if (sourceChanges && !isPlatformBackdrop && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) resolveSourceAgain()
    invalidate()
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
    updateCornerClip()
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
