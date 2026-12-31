package com.sbaiahmed1.reactnativeblur

import android.graphics.Matrix
import android.graphics.PixelFormat
import android.graphics.Point
import android.graphics.RecordingCanvas
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import java.util.BitSet
import kotlin.math.ceil
import kotlin.math.floor

/** Records each host's backdrop from the RenderNodes of the views painted behind it, without running any view's draw code. */
@RequiresApi(Build.VERSION_CODES.S)
internal class BehindSource private constructor(
  private val root: View,
  // The activity decor behind a host that lives in another window, such as a Modal.
  private val behindDecor: View?
) : BackdropSource, ViewTreeObserver.OnPreDrawListener, ViewTreeObserver.OnDrawListener {

  private val hosts = LinkedHashSet<BackdropHostView>()
  private val reductions = HashMap<BackdropHostView, Array<RenderNode>>()
  // The glass hosts drawn by shared passes in this frame, with their pass and their place in it.
  private val sharedPasses = ArrayList<SharedGlass>()
  private val sharedPlaces = HashMap<BackdropHostView, SharedPlace>()
  // The capture and blur of a glass host that cannot share a pass.
  private val ownPasses = HashMap<BackdropHostView, SharedGlass>()
  private val glassLenses = HashMap<BackdropHostView, RenderNode>()
  private val glassMembers = ArrayList<GlassMember>()
  private val glassGroups = ArrayList<GlassGroup>()
  private var gatherShader: GatherShader? = null
  private val sharedFades = ArrayList<SharedFade>()
  private val fadePlaces = HashMap<BackdropHostView, FadePlace>()
  private val fadeMembers = ArrayList<GlassMember>()
  // The capture and blur of a progressive blur that cannot share a pass.
  private val ownFades = HashMap<BackdropHostView, SharedFade>()
  private val offsetValues = FloatArray(9)
  private val offset = IntArray(2)
  private val levelMatrix = Matrix()
  private val inverseMatrix = Matrix()
  private val memberRect = RectF()
  private val rootVisible = Rect()
  private val rootOffset = Point()
  private val seenBounds = RectF()
  private var observer: ViewTreeObserver? = null
  private var behindInvalidator: BehindWindowInvalidator? = null
  private var frame = 0L

  private val path = ArrayList<View>()
  private val children = ArrayList<BehindOrder.Child>()
  private val candidates = ArrayList<View>()
  private val hostToRoot = Matrix()
  private val rootToHost = Matrix()
  private val step = Matrix()
  private val hostRects = ArrayList<RectF>()
  // The same rects grown to the whole blocks a capture covers.
  private val captureRects = ArrayList<RectF>()
  private var openedGroups = 0
  private var maxTexture = 0
  private val animations = AnimationMatrices()
  private val paintBounds = PaintBounds(animations)
  private val visibleRect = Rect()
  private val location = IntArray(2)
  private val decorLocation = IntArray(2)

  private val ids = HashMap<BackdropHostView, Int>()
  private var nextId = 0
  private val budget = BackdropBudget()
  private val walks = BackdropWalks()
  // Every view on the way from a host up to the root, with the ids of the hosts at or below it.
  private val hostsUnder = HashMap<View, BitSet>()
  // Each host's way up to the root when hostsUnder was filled, which stays right until one of them changes.
  private val chains = HashMap<BackdropHostView, Array<View>>()
  private val bitSets = ArrayList<BitSet>()
  private val leafIds = HashMap<View, IntArray>()
  private val dispatchPositions = HashMap<ViewGroup, IntArray>()
  private val recordOrder = ArrayList<BackdropHostView>()
  private val paintPaths = HashMap<BackdropHostView, List<HostPaintOrder.Step>>()
  private val levelCandidates = ArrayList<ArrayList<View>>()
  private val levelBehind = ArrayList<List<Int>>()
  // Per level, the first leaf and the leaf count of each candidate in levelBehind's order.
  private val levelLeafRanges = ArrayList<IntArray>()
  private val leaves = ArrayList<IntArray>()
  private var forced = IntArray(4)
  private var plan = BackdropBudget.Plan(0, 0, 1)
  private var frameVisits = 0
  private var frameRecordings = 0
  private var loggedVisits = -1
  private val ancestors = ArrayList<NestedCut.Ancestor>()
  private val cutMatrix = Matrix()
  private val cutStep = Matrix()
  private val cutRect = RectF()
  private val replay = FlatReplay(animations) { hostsUnder.containsKey(it) }
  private val lists = ListReplay()
  private val behindLists = ListReplay(behindWindow = true)
  private val behindRect = RectF()
  private var behindWalks = 0
  private var lateHost: BackdropHostView? = null
  private val ownRedraw = OwnRedraw()
  private val drawGap = DrawGap()
  private val windowLayer = WindowLayer()
  private val classify: (View) -> BackdropReference = { referenceOf(it) }
  // The leaf of every host id the current plan reaches, for a replay that keeps some of a view's hosts.
  private val leafOfId = HashMap<Int, Int>()
  private val leafViews = ArrayList<View>()
  private val plannedLeaves = ArrayList<IntArray>()
  private val paidLeaves = ArrayList<IntArray>()
  private var leafFull = BooleanArray(16)
  private var leafVisible = BooleanArray(16)
  private val hostRect = RectF()
  private val rootRects = HashMap<View, RectF>()
  private val rectPool = ArrayList<RectF>()
  private var rectsUsed = 0
  private val rootMatrix = Matrix()
  private val rootStep = Matrix()
  // The levels of the host ancestors in forced, in the same order.
  private var forcedLevels = IntArray(4)
  private var forcedCount = 0

  override fun addHost(host: BackdropHostView) {
    if (!hosts.add(host)) return
    ids[host] = nextId++
    chains.clear()
    if (hosts.size == 1) {
      observer = root.viewTreeObserver.also {
        it.addOnPreDrawListener(this)
        it.addOnDrawListener(this)
      }
      behindDecor?.let { behindInvalidator = BehindWindowInvalidator.install(it, root, behindLists::beforeBehindDraws) }
    }
    host.postInvalidateOnAnimation()
  }

  override fun removeHost(host: BackdropHostView) {
    if (!hosts.remove(host)) return
    ids.remove(host)?.let {
      budget.forget(it)
      walks.forget(it)
    }
    chains.clear()
    replay.remove(host)
    dropOwnPasses(host)
    glassLenses.remove(host)?.discardDisplayList()
    if (hosts.isNotEmpty()) return
    sharedPasses.forEach { it.discard() }
    sharedPasses.clear()
    sharedFades.forEach { it.discard() }
    sharedFades.clear()
    replay.clear()
    lists.clear()
    behindLists.clear()
    lateHost = null
    windowLayer.discard()
    animations.clear()
    paintBounds.clear()
    hostsUnder.clear()
    leafIds.clear()
    observer?.let { removeListeners(it) }
    observer = null
    behindInvalidator?.remove()
    behindInvalidator = null
    if (sources[root] === this) sources.remove(root)
  }

  private fun removeListeners(observer: ViewTreeObserver) {
    if (!observer.isAlive) return
    observer.removeOnPreDrawListener(this)
    try {
      observer.removeOnDrawListener(this)
    } catch (e: IllegalStateException) {
      // An observer that is calling its draw listeners keeps them until it is done.
      root.post { if (observer.isAlive && this.observer !== observer) observer.removeOnDrawListener(this) }
    }
  }

  // The last call before the views draw.
  override fun onDraw() {
    val dirty = root.rootView.isDirty
    val now = SystemClock.uptimeMillis()
    // A listener that ran after onPreDraw can still have moved something.
    if (ownRedraw.skips && !dirty) {
      ownRedraw.onDraw(false, now)
      return
    }
    // The host that paints last draws again to record the lists as they drew, since a fling can move any of them in its draw.
    val afterPause = drawGap.isAfterPause(now, DrawGap.frameMs(root.display?.refreshRate))
    lateHost = if (lists.record(dirty, afterPause)) recordOrder.lastOrNull()?.also { it.invalidate() } else null
    if (behindDecor != null) behindLists.recordBehind()
    if (dirty) drawGap.onDrawn(now)
    ownRedraw.onDraw(lateHost != null, now)
    animations.settle()
    animations.sweep()
  }

  override fun onHostDraw(host: BackdropHostView) {
    if (host !== lateHost) return
    lateHost = null
    lists.recordDrawn(host)
    drawGap.onDrawn(SystemClock.uptimeMillis())
  }

  override fun onPreDraw(): Boolean {
    ownRedraw.beginPass(root.rootView.isDirty, SystemClock.uptimeMillis())
    if (ownRedraw.skips) return true
    frame++
    animations.beginFrame()
    paintBounds.beginFrame()
    if (!chainsHold()) markHostsUnder()
    recordOrder.clear()
    for (host in hosts) {
      // A host that draws no backdrop references none.
      if (!host.wantsBackdrop) ids[host]?.let {
        budget.forget(it)
        walks.forget(it)
      }
      // A host scrolled off screen records again on the pre-draw of the frame that shows it.
      else if (host.isBackdropVisible && isOnScreen(host)) recordOrder.add(host)
    }
    // Paint order, so every host a backdrop references has recorded this frame.
    if (recordOrder.size > 1) {
      for (host in recordOrder) paintPaths[host] = paintPath(host)
      recordOrder.sortWith { a, b -> HostPaintOrder.compare(paintPaths.getValue(a), paintPaths.getValue(b)) }
    }
    frameVisits = 0
    frameRecordings = 0
    replay.beginFrame()
    lists.beginFrame()
    behindLists.beginFrame()
    behindDecor?.let { recordWindow(it) }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) recordSharedGlass()
    for (host in recordOrder) host.onBackdropFrame()
    // For the next frame, since the walks are known only once every host has recorded.
    if (behindDecor != null) behindWalks = countBehindWalks()
    sharedPlaces.clear()
    fadePlaces.clear()
    replay.endFrame()
    logVisits()
    paintBounds.endFrame()
    paintPaths.clear()
    dispatchPositions.clear()
    rootRects.clear()
    rectsUsed = 0
    return true
  }

  // Whether every host still hangs from the root by the views hostsUnder was filled with.
  private fun chainsHold(): Boolean {
    if (chains.size != hosts.size) return false
    for (host in hosts) {
      val chain = chains[host] ?: return false
      for (index in 0 until chain.size - 1) if (chain[index].parent !== chain[index + 1]) return false
      val top = chain[chain.size - 1]
      if (top !== root && top.parent is View) return false
    }
    return true
  }

  private fun markHostsUnder() {
    hostsUnder.clear()
    leafIds.clear()
    chains.clear()
    var used = 0
    for (host in hosts) {
      val id = ids[host] ?: continue
      path.clear()
      var view: View? = host
      while (view != null) {
        path.add(view)
        var bits = hostsUnder[view]
        if (bits == null) {
          if (used == bitSets.size) bitSets.add(BitSet())
          bits = bitSets[used++].also { it.clear() }
          hostsUnder[view] = bits
        }
        bits.set(id)
        if (view === root) break
        view = view.parent as? View
      }
      chains[host] = path.toTypedArray()
    }
  }

  // The host's place at every level from the root's child down, for HostPaintOrder.
  private fun paintPath(host: View): List<HostPaintOrder.Step> {
    val steps = ArrayList<HostPaintOrder.Step>()
    var child = host
    while (child !== root) {
      val parent = child.parent as? ViewGroup ?: break
      val index = parent.indexOfChild(child)
      val position = if (index < 0) BehindOrder.DISAPPEARING else dispatchPositionsOf(parent)[index]
      steps.add(HostPaintOrder.Step(parent, BehindOrder.Child(position, child.z, isDrawnByParent(child))))
      child = parent
    }
    steps.reverse()
    return steps
  }

  private fun dispatchPositionsOf(parent: ViewGroup): IntArray =
    dispatchPositions.getOrPut(parent) {
      val count = parent.childCount
      IntArray(count).also { out ->
        BehindOrder.fillDispatchPositions(out, count, ChildDrawingOrder.isEnabled(parent)) { parent.getChildDrawingOrder(it) }
      }
    }


  private fun logVisits() {
    if (frameRecordings == 0 || frameVisits == loggedVisits || !Log.isLoggable(TAG, Log.DEBUG)) return
    loggedVisits = frameVisits
    Log.d(TAG, "backdrop visits $frameVisits over $frameRecordings hosts")
  }

  // getGlobalVisibleRect leaves out legacy view animations, which can draw a host laid out off screen on screen, so a host
  // under one always counts as on screen.
  private fun isOnScreen(host: View): Boolean = animations.isAnimated(host, root) || host.getGlobalVisibleRect(visibleRect)

  // Glass gets blurred content through its lens node only.
  override fun blursContent(host: BackdropHostView): Boolean = glassLenses.containsKey(host)

  // A new key on every pre-draw, so a visible host re-records once per frame.
  override fun contentKey(host: BackdropHostView): Any = frame

  override fun applyEffect(node: RenderNode, effect: RenderEffect, host: BackdropHostView): Boolean {
    (glassLenses[host] ?: node).setRenderEffect(effect)
    return true
  }

  override fun recordInto(node: RenderNode, host: BackdropHostView): Boolean {
    val contentScale = host.contentScale
    val place = sharedPlaces[host]
    if (place != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      host.setTurned(false)
      recordLens(node, host, contentScale) { place.pass.draw(it, place.index) }
      return true
    }
    val fade = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) null else fadePlaces[host]?.also { host.setTurned(false) } ?: recordOwnFade(node, host)
    val origins = fade?.pass?.origins
    if (origins !== host.fadeOrigins && !(origins != null && origins.contentEquals(host.fadeOrigins))) {
      host.fadeOrigins = origins
      host.renewEffect()
    }
    if (fade != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      recordFade(node, host, fade)
      return true
    }
    if (!buildPath(host) || !hostToRoot.invert(rootToHost)) return false
    updateTurned(node, host)
    if (host.nodeAtCaptureScale) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ownFades.remove(host)?.discard()
      recordScaled(node, host, host.downsample)
      return true
    }
    return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && recordOwnPass(node, host, contentScale)
  }

  // Without a layer to cut them in, the corners stay with the outline.
  private fun updateTurned(node: RenderNode, host: BackdropHostView) {
    hostToRoot.getValues(offsetValues)
    host.setTurned(TurnedFace.turns(offsetValues) && maxOf(host.width, host.height) + maxOf(host.downsample, TurnedFace.BORDER * 2) <= textureLimit())
  }

  // The same steps as a shared pass, so a host that starts or stops sharing looks the same.
  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun recordOwnFade(node: RenderNode, host: BackdropHostView): FadePlace? {
    if (textureLimit() < SheetLayout.MAX_SIZE) return null
    val fade = host.fadeParts ?: return null
    val blurRadius = host.sharedBlurRadius ?: return null
    val shader = FadeShaders.gather(root) ?: return null
    val rows = FadeShaders.rows(root) ?: return null
    if (!buildPath(host) || !hostToRoot.invert(rootToHost)) return null
    reductions.remove(host)?.forEach { it.discardDisplayList() }
    val pass = ownFades.getOrPut(host) { SharedFade() }
    pass.clear()
    val index = pass.add(fade, 0, 0, seenPart(host, fade), blurRadius)
    if (index < 0) return null
    updateTurned(node, host)
    pass.record(shader, rows) {
      it.concat(rootToHost)
      drawBehind(it, host)
    }
    ids[host]?.let { walks[it] = pass.walks }
    return FadePlace(pass, index)
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun recordFade(node: RenderNode, host: BackdropHostView, place: FadePlace) {
    val fade = host.fadeParts ?: return
    val width = maxOf(fade.width, place.pass.columnWidth())
    val height = maxOf(fade.height, place.pass.columnHeight())
    node.setPosition(0, 0, width, height)
    node.setPivotX(0f)
    node.setPivotY(0f)
    node.setScaleX(SharedFade.SCALE.toFloat())
    node.setScaleY(SharedFade.SCALE.toFloat())
    record(node, width, height) { place.pass.draw(it, place.index) }
  }

  // The lens draws view px past its own small bounds, so the view-size node around it damages the whole host.
  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private inline fun recordLens(node: RenderNode, host: BackdropHostView, scale: Int, draw: (RecordingCanvas) -> Unit) {
    val lens = glassLenses.getOrPut(host) {
      // An outer node that held the effect itself, as one too large for a texture does, would apply it twice.
      node.setRenderEffect(null)
      host.renewEffect()
      RenderNode("RNBackdropLens").also {
        it.setUseCompositingLayer(true, null)
        it.setClipToBounds(false)
      }
    }
    val width = BackdropReduction.nodeSize(host.width, scale) + SharedGlass.MARGIN * 2
    val height = BackdropReduction.nodeSize(host.height, scale) + SharedGlass.MARGIN * 2
    lens.setPosition(0, 0, width, height)
    record(lens, width, height, draw)
    node.setPosition(0, 0, host.width, host.height)
    node.setScaleX(1f)
    node.setScaleY(1f)
    record(node, host.width, host.height) { it.drawRenderNode(lens) }
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun recordOwnPass(node: RenderNode, host: BackdropHostView, scale: Int): Boolean {
    val radius = host.sharedBlurRadius ?: return false
    val shader = if (maxOf(host.width, host.height) + scale > textureLimit()) null else gatherShader()
    if (shader == null) {
      recordPlain(node, host)
      return true
    }
    val pass = ownPasses[host]?.takeIf { it.scale == scale } ?: SharedGlass(scale).also { ownPasses.put(host, it)?.discard() }
    pass.clear()
    val index = pass.add(host, 0, 0, radius)
    pass.record(shader) {
      it.concat(rootToHost)
      drawBehind(it, host)
    }
    recordLens(node, host, scale) { pass.draw(it, index) }
    return true
  }

  // What is behind the host at view size. Its own effect blurs it, unless the host is too large for a texture and gets no effect.
  private fun recordPlain(node: RenderNode, host: BackdropHostView) {
    dropOwnPasses(host)
    glassLenses.remove(host)?.let {
      it.discardDisplayList()
      host.renewEffect()
    }
    node.setPosition(0, 0, host.width, host.height)
    record(node, host.width, host.height) {
      it.concat(rootToHost)
      drawBehind(it, host)
    }
  }

  private fun textureLimit(): Int {
    if (maxTexture == 0) record(RenderNode("RNBackdropLimit"), 1, 1) { maxTexture = it.maximumBitmapWidth }
    return maxTexture
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun gatherShader(): GatherShader? = gatherShader ?: GatherShader.create(root)?.also { gatherShader = it }

  private fun dropOwnPasses(host: BackdropHostView) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      ownPasses.remove(host)?.discard()
      ownFades.remove(host)?.discard()
    }
    reductions.remove(host)?.forEach { it.discardDisplayList() }
  }

  // Glass hosts with no other host behind them, moved by whole px only, are drawn together.
  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun recordSharedGlass() {
    glassMembers.clear()
    glassGroups.clear()
    // A shared texture takes up to that size, so a device with a smaller limit blurs each host on its own.
    val canShare = textureLimit() >= SheetLayout.MAX_SIZE
    for (host in recordOrder) {
      if (canShare && maxOf(host.width, host.height) < SheetLayout.MAX_SIZE) glassMemberOf(host)?.let { (if (host.fadeParts == null) glassMembers else fadeMembers).add(it) }
    }
    recordSharedFades()
    val shader = if (glassMembers.isEmpty()) null else gatherShader()
    var used = 0
    if (shader != null) {
      GlassGroups.split(glassMembers, glassGroups)
      for (group in glassGroups) {
        var rest = group.members
        while (rest.isNotEmpty()) {
          val scale = rest[0].host.contentScale
          if (used == sharedPasses.size) sharedPasses.add(SharedGlass(scale))
          if (sharedPasses[used].scale != scale) {
            sharedPasses[used].discard()
            sharedPasses[used] = SharedGlass(scale)
          }
          val pass = sharedPasses[used].also { it.clear() }
          val taken = ArrayList<GlassMember>()
          val left = ArrayList<GlassMember>()
          for (member in rest) {
            val joins = GlassGroups.canJoin(member, taken, group.shared, scale)
            val index = if (joins) pass.add(member.host, member.left, member.top, member.blurRadius) else -1
            if (index < 0) {
              left.add(member)
              continue
            }
            taken.add(member)
            sharedPlaces[member.host] = SharedPlace(pass, index)
            ids[member.host]?.let {
              budget.plan(it, NO_IDS, emptyList())
              walks[it] = windowWalks()
            }
            dropOwnPasses(member.host)
          }
          pass.record(shader) { drawBehindAll(it, taken, group.shared, scale) }
          used++
          rest = left
        }
      }
    }
    while (sharedPasses.size > used) sharedPasses.removeAt(sharedPasses.size - 1).discard()
    glassMembers.clear()
    glassGroups.clear()
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun recordSharedFades() {
    val shader = if (fadeMembers.isEmpty()) null else FadeShaders.gather(root)
    val rows = if (shader == null) null else FadeShaders.rows(root)
    var used = 0
    if (shader != null && rows != null) {
      GlassGroups.split(fadeMembers, glassGroups)
      for (group in glassGroups) {
        // One on its own has nothing to share.
        var rest = if (group.members.size == 1) emptyList() else group.members
        while (rest.isNotEmpty()) {
          if (used == sharedFades.size) sharedFades.add(SharedFade())
          val pass = sharedFades[used].also { it.clear() }
          val taken = ArrayList<GlassMember>()
          val left = ArrayList<GlassMember>()
          for (member in rest) {
            val fade = member.host.fadeParts ?: continue
            rootToHost.setTranslate(-member.left.toFloat(), -member.top.toFloat())
            val joins = GlassGroups.canJoin(member, taken, group.shared, SharedFade.SCALE)
            val index = if (joins) pass.add(fade, member.left, member.top, seenPart(member.host, fade), member.blurRadius) else -1
            if (index < 0) {
              left.add(member)
              continue
            }
            taken.add(member)
            fadePlaces[member.host] = FadePlace(pass, index)
            ids[member.host]?.let { budget.plan(it, NO_IDS, emptyList()) }
            dropOwnPasses(member.host)
          }
          if (taken.isEmpty()) break
          pass.record(shader, rows) {
            drawBehindAll(it, taken, group.shared, SharedFade.SCALE)
            windowWalks()
          }
          for (member in taken) ids[member.host]?.let { walks[it] = pass.walks }
          used++
          rest = left
        }
      }
    }
    while (sharedFades.size > used) sharedFades.removeAt(sharedFades.size - 1).discard()
    fadeMembers.clear()
    glassGroups.clear()
  }

  // The walks one drawing of the window behind this one takes, or 1 without one. The renderer also walks hosts scrolled off screen.
  private fun windowWalks(): Int {
    val behind = behindDecor?.let { sources[it] } ?: return 1
    return 1 + behind.walks.sum(behind.ids.values)
  }

  // How often the hosts of this frame draw the window behind this one. Glass that shares a pass counts once, since a copy costs more than it saves there.
  private fun countBehindWalks(): Int {
    val once = windowWalks()
    var total = sharedPasses.size * once
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) for (pass in sharedFades) total += pass.walks
    for (host in recordOrder) if (host !in sharedPlaces && host !in fadePlaces) ids[host]?.let { total += walks[it] }
    // A blur in that window adds walks of its own, which the copy does not save.
    return BackdropWalks.windowDraws(total, once)
  }

  // Needs the plan of the host.
  private fun walksBehind(cut: Int): Int {
    var total = if (cut == 0) windowWalks() else 1
    for (index in 0 until minOf(plan.forcedKept, forcedCount)) total += walks[forced[index]]
    for (index in leaves.indices) if (leafFull[index]) for (id in leaves[index]) total += walks[id]
    return total
  }

  // The px of a host inside every clip above it, up to the end of its last node px where nothing cuts it. Needs rootToHost.
  private fun seenPart(host: BackdropHostView, fade: FadeParts): Rect {
    val seen = Rect(0, 0, host.width, host.height)
    if (!animations.isAnimated(host, root) && host.getGlobalVisibleRect(visibleRect) && root.getGlobalVisibleRect(rootVisible, rootOffset)) {
      seenBounds.set(visibleRect)
      seenBounds.offset(-(rootOffset.x + root.scrollX).toFloat(), -(rootOffset.y + root.scrollY).toFloat())
      rootToHost.mapRect(seenBounds)
      val left = ceil(seenBounds.left - SEEN_SLOP).toInt()
      val top = ceil(seenBounds.top - SEEN_SLOP).toInt()
      val right = floor(seenBounds.right + SEEN_SLOP).toInt()
      val bottom = floor(seenBounds.bottom + SEEN_SLOP).toInt()
      if (left < right && top < bottom) seen.intersect(left, top, right, bottom)
    }
    if (seen.right == host.width) seen.right = fade.width * SharedFade.SCALE
    if (seen.bottom == host.height) seen.bottom = fade.height * SharedFade.SCALE
    return seen
  }

  private fun glassMemberOf(host: BackdropHostView): GlassMember? {
    val blurRadius = host.sharedBlurRadius ?: return null
    if (!buildPath(host) || !GlassGroups.wholeOffset(hostToRoot, offsetValues, offset)) return null
    for (level in 1 until path.size - 1) if (path[level] is BackdropHostView) return null
    val levels = collectLevels(0)
    val behind = ArrayList<List<View>>(levels)
    for (level in 0 until levels) {
      val views = levelBehind[level].map { levelCandidates[level][it] }
      if (views.any { it in hostsUnder }) return null
      behind.add(views)
    }
    return GlassMember(host, blurRadius, offset[0], offset[1], ArrayList(path), behind)
  }

  // Draws in root px what is behind every member: the views they share once, then each member's own ones inside its rect.
  private fun drawBehindAll(canvas: RecordingCanvas, members: List<GlassMember>, shared: Int, scale: Int) {
    behindDecor?.let { decor ->
      memberRect.setEmpty()
      for (member in members) {
        val right = member.left + BackdropReduction.nodeSize(member.host.width, scale) * scale
        val bottom = member.top + BackdropReduction.nodeSize(member.host.height, scale) * scale
        memberRect.union(member.left.toFloat(), member.top.toFloat(), right.toFloat(), bottom.toFloat())
      }
      drawDecor(canvas, decor, memberRect)
    }
    val first = members[0].path
    levelMatrix.reset()
    val top = canvas.save()
    for (level in 0 until shared) {
      val parent = first[level] as ViewGroup
      parent.background?.draw(canvas)
      canvas.translate(-parent.scrollX.toFloat(), -parent.scrollY.toFloat())
      levelMatrix.preTranslate(-parent.scrollX.toFloat(), -parent.scrollY.toFloat())
      if (level == shared - 1) break
      drawCulledViews(canvas, sharedViews(parent, members, level), members, scale)
      val child = ViewMatrices.node(first[level + 1], step, animations.of(first[level + 1]))
      canvas.concat(child)
      levelMatrix.preConcat(child)
    }
    canvas.restoreToCount(top)
    for (member in members) {
      val save = canvas.save()
      canvas.clipRect(
        member.left, member.top,
        member.left + BackdropReduction.nodeSize(member.host.width, scale) * scale,
        member.top + BackdropReduction.nodeSize(member.host.height, scale) * scale
      )
      canvas.concat(levelMatrix)
      drawCulledViews(canvas, member.behind[shared - 1], listOf(member), scale)
      for (level in shared until member.behind.size) {
        val parent = member.path[level] as ViewGroup
        canvas.concat(ViewMatrices.node(parent, step, animations.of(parent)))
        parent.background?.draw(canvas)
        canvas.translate(-parent.scrollX.toFloat(), -parent.scrollY.toFloat())
        drawViews(canvas, member.behind[level])
      }
      canvas.restoreToCount(save)
    }
  }

  // The views behind any member at a level where all of them have the same parent and path child, in paint order.
  private fun sharedViews(parent: ViewGroup, members: List<GlassMember>, level: Int): List<View> {
    val first = members[0].behind[level]
    if (members.all { it.behind[level] == first }) return first
    val union = HashSet<View>()
    for (member in members) union.addAll(member.behind[level])
    val order = dispatchPositionsOf(parent)
    return union.sortedWith(compareBy({ it.z }, { order[parent.indexOfChild(it)] }))
  }

  private fun drawViews(canvas: RecordingCanvas, views: List<View>) {
    if (views.isEmpty()) return
    canvas.enableZ()
    for (view in views) RenderNodeAccess.nodeOf(view)?.let { canvas.drawRenderNode(it) }
    canvas.disableZ()
  }

  // Needs levelMatrix, which maps the px of the parent of [views] to the root.
  private fun drawCulledViews(canvas: RecordingCanvas, views: List<View>, members: List<GlassMember>, scale: Int) {
    if (views.isEmpty()) return
    val canCull = levelMatrix.invert(inverseMatrix)
    canvas.enableZ()
    for (view in views) {
      val list = if (canCull) listNode(view, members, scale) else null
      (list ?: RenderNodeAccess.nodeOf(view))?.let { canvas.drawRenderNode(it) }
    }
    canvas.disableZ()
  }

  // The stand-in for a long list that keeps the rows any member reaches, or null to draw the view itself.
  private fun listNode(view: View, members: List<GlassMember>, scale: Int): RenderNode? {
    var node: RenderNode? = null
    for (member in members) {
      val right = member.left + BackdropReduction.nodeSize(member.host.width, scale) * scale
      val bottom = member.top + BackdropReduction.nodeSize(member.host.height, scale) * scale
      memberRect.set(member.left.toFloat(), member.top.toFloat(), right.toFloat(), bottom.toFloat())
      inverseMatrix.mapRect(memberRect)
      node = lists.nodeFor(view, memberRect) ?: return null
    }
    return node
  }

  // A power-of-two scale records at full size and halves down to the node 2x2 px at a time, which averages layers, stretches and bitmaps behind the host.
  private fun recordScaled(node: RenderNode, host: BackdropHostView, downsample: Int) {
    val hops = BackdropReduction.hops(downsample)
    val width = BackdropReduction.nodeSize(host.width, downsample)
    val height = BackdropReduction.nodeSize(host.height, downsample)
    node.setPosition(0, 0, width, height)
    node.setPivotX(0f)
    node.setPivotY(0f)
    node.setScaleX(downsample.toFloat())
    node.setScaleY(downsample.toFloat())
    if (hops == 0) {
      record(node, width, height) { recordBehind(it, downsample, host) }
      return
    }
    var levels = reductions[host]
    if (levels == null || levels.size != hops) {
      levels?.forEach { it.discardDisplayList() }
      levels = Array(hops) { RenderNode("RNBackdropReduction").also { it.setUseCompositingLayer(true, null) } }
      reductions[host] = levels
    }
    val first = levels[0]
    val firstWidth = BackdropReduction.levelSize(width, hops, 0)
    val firstHeight = BackdropReduction.levelSize(height, hops, 0)
    first.setPosition(0, 0, firstWidth, firstHeight)
    record(first, firstWidth, firstHeight) { recordBehind(it, BackdropReduction.recordScale(downsample), host) }
    for (level in 1 until hops) {
      val levelWidth = BackdropReduction.levelSize(width, hops, level)
      val levelHeight = BackdropReduction.levelSize(height, hops, level)
      levels[level].setPosition(0, 0, levelWidth, levelHeight)
      record(levels[level], levelWidth, levelHeight) { halve(it, levels[level - 1]) }
    }
    record(node, width, height) { halve(it, levels[hops - 1]) }
  }

  private inline fun record(node: RenderNode, width: Int, height: Int, draw: (RecordingCanvas) -> Unit) {
    val canvas = node.beginRecording(width, height)
    try {
      draw(canvas)
    } finally {
      node.endRecording()
    }
  }

  private fun recordBehind(canvas: RecordingCanvas, scale: Int, host: BackdropHostView) {
    canvas.scale(1f / scale, 1f / scale)
    canvas.concat(rootToHost)
    drawBehind(canvas, host)
  }

  private fun halve(canvas: RecordingCanvas, level: RenderNode) {
    canvas.scale(0.5f, 0.5f)
    canvas.drawRenderNode(level)
  }

  // Fills path with root..host, hostToRoot, and the host's bounds in each parent's content space for culling.
  private fun buildPath(host: View): Boolean {
    path.clear()
    var view: View? = host
    while (view != null) {
      path.add(view)
      if (view === root) break
      view = view.parent as? View
    }
    if (path.last() !== root) return false
    path.reverse()
    while (hostRects.size < path.size) {
      hostRects.add(RectF())
      captureRects.add(RectF())
    }
    val block = (host as? BackdropHostView)?.downsample ?: 1
    val captureWidth = BackdropReduction.nodeSize(host.width, block) * block.toFloat()
    val captureHeight = BackdropReduction.nodeSize(host.height, block) * block.toFloat()
    hostToRoot.reset()
    for (i in path.size - 1 downTo 1) {
      val parent = path[i - 1]
      hostToRoot.postConcat(ViewMatrices.node(path[i], step, animations.of(path[i])))
      hostRects[i - 1].set(0f, 0f, host.width.toFloat(), host.height.toFloat())
      hostToRoot.mapRect(hostRects[i - 1])
      captureRects[i - 1].set(0f, 0f, captureWidth, captureHeight)
      hostToRoot.mapRect(captureRects[i - 1])
      hostToRoot.postTranslate(-parent.scrollX.toFloat(), -parent.scrollY.toFloat())
    }
    return true
  }

  // Only a sibling that paints over part of the host can reach its pixels, and skipping the rest keeps hwui's walk linear while hosts do not overlap each other.
  // Among many siblings, one that only touches the last captured block is kept too.
  private fun overlapsHost(child: View, level: Int): Boolean {
    if (paintBounds.reaches(child, hostRects[level])) return true
    openedGroups += paintBounds.groupsIn(child)
    return openedGroups > OVERFLOW_VIEW_BUDGET && paintBounds.reaches(child, captureRects[level])
  }

  // Returns the walks one drawing of it takes.
  private fun drawBehind(canvas: RecordingCanvas, host: BackdropHostView): Int {
    var cut = cutLevel(host)
    var levels = collectLevels(cut)
    planBackdrop(host, cut, levels)
    // A cut ancestor the plan cannot keep would leave nothing above it, so the walk starts at the root instead.
    if (!NestedCut.cutHolds(cut, forcedLevels, forcedCount, plan.forcedKept)) {
      cut = 0
      levels = collectLevels(cut)
      planBackdrop(host, cut, levels)
    }
    ids[host]?.let {
      frameVisits += budget.visits(it)
      frameRecordings++
    }
    // An opaque host ancestor covers the decor and every level above it, which then only place the canvas.
    if (cut == 0) behindDecor?.let { if (!windowLayer.draw(canvas, host)) drawDecor(canvas, it, captureRects[0]) }
    // Forced references past the plan are the farthest ones, so every host ancestor at or above this level draws flat.
    val flatAncestorsFrom = if (plan.forcedKept < forcedCount) forcedLevels[plan.forcedKept] else -1
    for (level in 0 until levels) {
      val parent = path[level] as ViewGroup
      if (level >= cut) {
        parent.background?.draw(canvas)
        if (parent is BackdropHostView) {
          if (level > flatAncestorsFrom) parent.drawOwnBackdrop(canvas) else parent.drawFlat(canvas)
        }
      }
      canvas.translate(-parent.scrollX.toFloat(), -parent.scrollY.toFloat())
      val behind = levelBehind[level]
      if (behind.isNotEmpty()) {
        val levelViews = levelCandidates[level]
        val ranges = levelLeafRanges[level]
        canvas.enableZ()
        for (k in behind.indices) {
          val view = levelViews[behind[k]]
          // No display list check: a child attached this frame records after pre-draw, and the reference picks it up at sync.
          val start = ranges[k * 2]
          val count = ranges[k * 2 + 1]
          var full = 0
          for (leaf in start until start + count) if (leafFull[leaf]) full++
          val node = when (BackdropReference.of(full, count)) {
            BackdropReference.NODE -> lists.nodeFor(view, captureRects[level]) ?: RenderNodeAccess.nodeOf(view)
            BackdropReference.FLAT -> replay.flatProxy(view)
            BackdropReference.REPLAY -> replay.replayProxy(view, host, classify)
          }
          node?.let { canvas.drawRenderNode(it) }
        }
        canvas.disableZ()
      }
      canvas.concat(ViewMatrices.node(path[level + 1], step, animations.of(path[level + 1])))
    }
    val total = walksBehind(cut)
    ids[host]?.let { walks[it] = total * host.backdropPlaces }
    return total
  }

  // The level of the nearest host ancestor whose opaque backdrop holds the whole host, or 0.
  private fun cutLevel(host: BackdropHostView): Int {
    ancestors.clear()
    for (level in 1 until path.size - 1) {
      val ancestor = path[level] as? BackdropHostView ?: continue
      val opaque = ancestor.opaqueBackdrop
      ancestors.add(NestedCut.Ancestor(level, opaque, opaque && liesInside(host, ancestor)))
    }
    if (ancestors.none { it.opaque && it.containsHost }) return 0
    return NestedCut.startLevel(ancestors, isWindowOpaque(host))
  }

  private fun liesInside(host: View, ancestor: View): Boolean {
    if (!ViewMatrices.toAncestor(host, ancestor, cutMatrix, cutStep, animations::of)) return false
    cutRect.set(0f, 0f, host.width.toFloat(), host.height.toFloat())
    cutMatrix.mapRect(cutRect)
    return cutRect.left >= -EDGE_SLOP && cutRect.top >= -EDGE_SLOP &&
      cutRect.right <= ancestor.width + EDGE_SLOP && cutRect.bottom <= ancestor.height + EDGE_SLOP
  }

  @Suppress("DEPRECATION")
  private fun isWindowOpaque(host: View): Boolean =
    CaptureRoots.activityDecor(host)?.background?.opacity == PixelFormat.OPAQUE

  // Keeps each level's candidates from [cut] down and the ones painted before the path child, since fillCandidates reuses its buffers.
  private fun collectLevels(cut: Int): Int {
    var levels = 0
    for (i in 1 until path.size) {
      val parent = path[i - 1] as? ViewGroup ?: break
      val pathChild = path[i]
      if (levelCandidates.size == levels) {
        levelCandidates.add(ArrayList())
        levelBehind.add(emptyList())
        levelLeafRanges.add(IntArray(8))
      }
      if (levels < cut) {
        levelCandidates[levels].clear()
        levelBehind[levels] = emptyList()
      } else {
        val pathIndex = fillCandidates(parent, pathChild, i - 1)
        levelCandidates[levels].apply {
          clear()
          addAll(candidates)
        }
        levelBehind[levels] = BehindOrder.behind(children, pathIndex, pathChild.z)
      }
      levels++
    }
    return levels
  }

  // Plans the host's references: its host ancestors, nearest first down to [cut], and the hosts painted behind it.
  private fun planBackdrop(host: BackdropHostView, cut: Int, levels: Int) {
    forcedCount = 0
    leaves.clear()
    leafViews.clear()
    leafOfId.clear()
    for (level in levels - 1 downTo cut) {
      val parent = path[level] as? BackdropHostView ?: continue
      val parentId = ids[parent] ?: continue
      if (forcedCount == forced.size) {
        forced = forced.copyOf(forcedCount * 2)
        forcedLevels = forcedLevels.copyOf(forcedCount * 2)
      }
      forcedLevels[forcedCount] = level
      forced[forcedCount++] = parentId
    }
    for (level in levels - 1 downTo cut) {
      val behind = levelBehind[level]
      if (levelLeafRanges[level].size < behind.size * 2) levelLeafRanges[level] = IntArray(behind.size * 4)
      val ranges = levelLeafRanges[level]
      val levelViews = levelCandidates[level]
      for (k in behind.indices.reversed()) {
        val start = leaves.size
        collectLeaves(levelViews[behind[k]], leaves)
        ranges[k * 2] = start
        ranges[k * 2 + 1] = leaves.size - start
      }
    }
    val count = leaves.size
    for (index in 0 until count) for (leafId in leaves[index]) leafOfId[leafId] = index
    if (leafFull.size < count) {
      leafFull = BooleanArray(count * 2)
      leafVisible = BooleanArray(count * 2)
    }
    val id = ids[host]
    if (id == null) {
      plan = FULL_PLAN
      leafFull.fill(true, 0, count)
      return
    }
    // A leaf outside the host's rect adds no pixels to its backdrop, so leaves inside it are planned first.
    hostRect.set(rootRect(host))
    hostRect.inset(-host.downsample.toFloat(), -host.downsample.toFloat())
    for (index in 0 until count) leafVisible[index] = RectF.intersects(rootRect(leafViews[index]), hostRect)
    val order = LeafOrder.visibleFirst(leafVisible, count)
    plannedLeaves.clear()
    for (index in order) plannedLeaves.add(leaves[index])
    plan = budget.plan(id, forced.copyOf(forcedCount), plannedLeaves)
    leafFull.fill(false, 0, count)
    for (planned in 0 until minOf(plan.fullLeaves, count)) leafFull[order[planned]] = true
    payForWholeViews(id, cut, levels)
  }

  // A view whose leaves inside the host's rect are all full goes by node as before, so its flat leaves are paid instead.
  private fun payForWholeViews(id: Int, cut: Int, levels: Int) {
    for (level in levels - 1 downTo cut) {
      val ranges = levelLeafRanges[level]
      for (k in levelBehind[level].indices.reversed()) {
        val start = ranges[k * 2]
        val end = start + ranges[k * 2 + 1]
        var flat = false
        var visibleFlat = false
        for (leaf in start until end) {
          if (leafFull[leaf]) continue
          flat = true
          if (leafVisible[leaf]) visibleFlat = true
        }
        if (!flat || visibleFlat) continue
        paidLeaves.clear()
        for (leaf in start until end) if (!leafFull[leaf]) paidLeaves.add(leaves[leaf])
        if (budget.pay(id, paidLeaves)) leafFull.fill(true, start, end)
      }
    }
  }

  // [view]'s bounds in the root's px, once per frame, or the whole plane when it is not under the root.
  private fun rootRect(view: View): RectF =
    rootRects.getOrPut(view) {
      if (rectsUsed == rectPool.size) rectPool.add(RectF())
      val rect = rectPool[rectsUsed++]
      rect.set(0f, 0f, view.width.toFloat(), view.height.toFloat())
      if (ViewMatrices.toAncestor(view, root, rootMatrix, rootStep, animations::of)) rootMatrix.mapRect(rect) else rect.set(-Float.MAX_VALUE, -Float.MAX_VALUE, Float.MAX_VALUE, Float.MAX_VALUE)
      rect
    }

  // Whether the current plan keeps every host in [view] full, none of them, or some.
  private fun referenceOf(view: View): BackdropReference {
    val under = hostsUnder[view] ?: return BackdropReference.NODE
    var total = 0
    var full = 0
    var id = under.nextSetBit(0)
    while (id >= 0) {
      leafOfId[id]?.let { leaf ->
        total++
        if (leafFull[leaf]) full++
      }
      id = under.nextSetBit(id + 1)
    }
    return BackdropReference.of(full, total)
  }

  // The topmost hosts in [view]'s subtree, nearest first, each with the ids of the hosts nested in it.
  private fun collectLeaves(view: View, out: ArrayList<IntArray>) {
    val under = hostsUnder[view] ?: return
    if (view is BackdropHostView) {
      out.add(leafIds.getOrPut(view) { under.stream().toArray() })
      leafViews.add(view)
      return
    }
    val group = view as? ViewGroup ?: return
    val positions = dispatchPositionsOf(group)
    val order = BehindOrder.paintOrder(List(group.childCount) { BehindOrder.Child(positions[it], group.getChildAt(it).z, isDrawnByParent(group.getChildAt(it))) })
    for (k in order.indices.reversed()) collectLeaves(group.getChildAt(order[k]), out)
  }

  // Only a capture at full size and a whole px offset reads the same px from a layer as from the window itself.
  private fun recordWindow(decor: View) {
    windowLayer.beginFrame()
    if (recordOrder.size > 1) for (host in recordOrder) {
      if (!host.nodeAtCaptureScale || BackdropReduction.recordScale(host.downsample) != 1) continue
      if (!buildPath(host) || !GlassGroups.wholeOffset(hostToRoot, offsetValues, offset)) continue
      val block = host.downsample
      val width = BackdropReduction.nodeSize(host.width, block) * block
      val height = BackdropReduction.nodeSize(host.height, block) * block
      windowLayer.add(host, offset[0], offset[1], width, height)
    }
    windowLayer.record { drawDecor(it, decor, windowLayer.area) }
  }

  // Draws the window behind for a backdrop that shows [target] of the root.
  private fun drawDecor(canvas: RecordingCanvas, decor: View, target: RectF) {
    val decorNode = RenderNodeAccess.nodeOf(decor) ?: return
    decor.getLocationOnScreen(decorLocation)
    root.getLocationOnScreen(location)
    val x = (decorLocation[0] - location[0]).toFloat()
    val y = (decorLocation[1] - location[1]).toFloat()
    behindRect.set(target)
    behindRect.offset(-x, -y)
    val save = canvas.save()
    canvas.translate(x, y)
    canvas.drawRenderNode((if (BackdropWalks.payForCopy(behindWalks)) behindLists.nodeFor(decor, behindRect) else null) ?: decorNode)
    canvas.restoreToCount(save)
  }

  // Fills children and candidates with the path child and the siblings that overlap the host, and returns the path's index there.
  private fun fillCandidates(parent: ViewGroup, pathChild: View, level: Int): Int {
    val count = parent.childCount
    val positions = dispatchPositionsOf(parent)
    children.clear()
    candidates.clear()
    openedGroups = 0
    var pathIndex = BehindOrder.DISAPPEARING
    for (index in 0 until count) {
      val child = parent.getChildAt(index)
      val isPath = child === pathChild
      if (!isPath && !overlapsHost(child, level)) continue
      if (isPath) pathIndex = children.size
      candidates.add(child)
      children.add(BehindOrder.Child(positions[index], child.z, child.visibility == View.VISIBLE || child.animation != null))
    }
    return pathIndex
  }

  private class SharedPlace(val pass: SharedGlass, val index: Int)
  private class FadePlace(val pass: SharedFade, val index: Int)

  companion object {
    /** Whether the window of [decor] is only passing again for a host this library invalidated. */
    fun passesForItself(decor: View): Boolean = sources[decor]?.ownRedraw?.isOnlyCause(decor.isDirty, SystemClock.uptimeMillis()) == true

    private val NO_IDS = IntArray(0)
    private const val OVERFLOW_VIEW_BUDGET = 64
    private val sources = HashMap<View, BehindSource>()

    private const val TAG = "RNBackdrop"

    // A host this source has no id for references everything in full, as before planning.
    private val FULL_PLAN = BackdropBudget.Plan(Int.MAX_VALUE, Int.MAX_VALUE, 1)

    // Px a nested host may reach past its ancestor's bounds through float error and still count as inside.
    private const val EDGE_SLOP = 0.5f
    private const val SEEN_SLOP = 0.01f

    /** The shared source of [host]'s window, which also draws the activity behind a Modal's window. */
    fun forHost(host: BackdropHostView): BehindSource {
      val root = host.rootView
      return sources.getOrPut(root) { BehindSource(root, CaptureRoots.activityDecor(host)?.takeIf { it !== root }) }
    }
  }
}
