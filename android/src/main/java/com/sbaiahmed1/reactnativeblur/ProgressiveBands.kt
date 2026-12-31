package com.sbaiahmed1.reactnativeblur

/** One blur of a progressive band stack: an effect radius, its mask and the sigma the radius gives, all in node px. */
internal data class Band(val radius: Float, val mask: MaskSpec, val sigma: Float)

/**
 * Splits a progressive blur into bands whose sigma follows the iOS curve, DP_PER_AMOUNT x amount x t^3.
 * With [FadeCurve.SMOOTH] the sigma follows t^2 (3 - 2t) instead.
 */
internal object ProgressiveBands {
  const val COUNT = 9
  /** iOS takes blurAmount as a radius of about 2 pt of Gaussian sigma per unit at the plateau. */
  const val DP_PER_AMOUNT = 2f
  /** The plateau sigma stops growing here (amount 48), and only the onset moves past it. */
  const val CAP_DP = 96f
  private const val CENTER_FADE = 0.2f
  private const val RAMP_STOPS = 5

  /** Where band [k] is fully drawn: t is 0 at the clear edge and 1 where the plateau starts. */
  fun opaqueFrom(k: Int, reach: Float): Float = reach * Math.pow(2.0, -k / 3.0).toFloat()

  /** Fades a band in over the half node pixel of sigma after a blur starts to show. */
  fun weight(nodeSigma: Float): Float = ((nodeSigma - 0.5f) / 0.5f).coerceIn(0f, 1f)

  /** Where the iOS curve reaches the capped plateau sigma, 1 while the plateau is not capped. */
  fun reach(amount: Float): Float = Math.cbrt(capFraction(amount).toDouble()).toFloat()

  /** The capped plateau sigma as a fraction of the sigma [amount] asks for. */
  fun capFraction(amount: Float): Float {
    val target = DP_PER_AMOUNT * sanitized(amount)
    return if (target <= CAP_DP) 1f else CAP_DP / target
  }

  /** Where band [k] is fully drawn with [curve]: where the curve reaches the band's sigma, 2^-k of the plateau. */
  fun onset(k: Int, amount: Float, curve: FadeCurve): Float = when (curve) {
    FadeCurve.EASE_IN -> opaqueFrom(k, reach(amount))
    FadeCurve.SMOOTH -> FadeCurve.smoothInverse(capFraction(amount) * Math.pow(2.0, -k.toDouble()).toFloat())
  }

  /** The plateau sigma in view px, 0 for an amount of 0 or less. */
  fun plateauSigmaPx(amount: Float, density: Float): Float {
    val value = sanitized(amount)
    if (value <= 0f) return 0f
    return minOf(DP_PER_AMOUNT * value, CAP_DP) * density
  }

  /** The bands for a view of [width] x [height] view px on a node [scale] view px per px, strongest first. */
  fun bands(
    amount: Float,
    direction: String,
    startOffset: Float,
    width: Float,
    height: Float,
    scale: Int,
    density: Float,
    curve: FadeCurve = FadeCurve.EASE_IN
  ): List<Band> {
    val sigma = plateauSigmaPx(amount, density)
    val ramp = Ramp(amount, curve)
    val line = ProgressiveMask.spec(direction, startOffset, width, height)
    val center = direction == "center"
    val edges = direction == "edges"
    val solid = !center && !edges && startOffset >= 1f
    val out = ArrayList<Band>(COUNT)
    for (k in 0 until if (solid) 1 else COUNT) {
      val nodeSigma = sigma / (1 shl k) / scale
      val w = weight(nodeSigma)
      if (w <= 0f) break
      val stops = when {
        solid -> floatArrayOf(0f, 1f) to floatArrayOf(w, w)
        center -> centerStops(k, startOffset, w, ramp)
        edges -> edgesStops(k, startOffset, w, ramp)
        else -> edgeStops(k, w, ramp)
      }
      val mask = MaskSpec(line.x0 / scale, line.y0 / scale, line.x1 / scale, line.y1 / scale, stops.second, stops.first)
      out += Band(BlurRadius.effectRadius(nodeSigma), mask, nodeSigma)
    }
    return out
  }

  /** The bands by fade position on a node [scale] view px per px, strongest first. [solid] is one band over the whole view. */
  fun ramps(amount: Float, solid: Boolean, scale: Int, density: Float, curve: FadeCurve): List<BandRamp> {
    val sigma = plateauSigmaPx(amount, density)
    val ramp = Ramp(amount, curve)
    val out = ArrayList<BandRamp>(COUNT)
    for (k in 0 until if (solid) 1 else COUNT) {
      val nodeSigma = sigma / (1 shl k) / scale
      val w = weight(nodeSigma)
      if (w <= 0f) break
      val ts = if (solid) floatArrayOf(-1f, -1f) else ramp.ts(k)
      val stops = if (ts.size == RAMP_STOPS) ts else FloatArray(RAMP_STOPS) { ts[0] + (ts[1] - ts[0]) * it / (RAMP_STOPS - 1f) }
      out += BandRamp(nodeSigma, w, stops)
    }
    return out
  }

  private fun sanitized(amount: Float): Float =
    if (amount.isNaN() || amount.isInfinite()) BlurRadius.DEFAULT_AMOUNT else amount

  /**
   * Where band k fades in, as t values from where it starts to show to where it is fully drawn, and its alpha
   * at each of them. The cubic onsets are only 2^(1/3) apart, so a straight crossfade is enough there.
   * The smoothstep onsets near the plateau are far apart (0.5 to 1 for the strongest band), and a straight
   * crossfade would draw a 60/40 mix at t = 0.8, where the curve asks for 0.9 of the plateau. So SMOOTH
   * adds [inner] stops, at which the band alpha follows log2 of the sigma the curve asks for.
   */
  private class Ramp(private val amount: Float, private val curve: FadeCurve) {
    private val cap = capFraction(amount)

    /** Stops inside each band: 3 for SMOOTH, none for EASE_IN, whose straight crossfade is close enough. */
    private val inner = if (curve == FadeCurve.SMOOTH) 3 else 0

    fun onset(k: Int): Float = ProgressiveBands.onset(k, amount, curve)

    fun ts(k: Int): FloatArray {
      val base = cap * Math.pow(2.0, -(k + 1).toDouble()).toFloat()
      return FloatArray(inner + 2) {
        when (it) {
          0 -> onset(k + 1)
          inner + 1 -> onset(k)
          else -> FadeCurve.smoothInverse(base * Math.pow(2.0, it / (inner + 1.0)).toFloat())
        }
      }
    }

    fun alphas(w: Float) = FloatArray(inner + 2) { w * it / (inner + 1f) }
  }

  private fun edgeStops(k: Int, w: Float, ramp: Ramp): Pair<FloatArray, FloatArray> =
    floatArrayOf(0f) + ramp.ts(k) + 1f to floatArrayOf(0f) + ramp.alphas(w) + w

  // Both fades mirror each other around the middle, which the clamp at 0.3 keeps them from crossing.
  private fun centerStops(k: Int, startOffset: Float, w: Float, ramp: Ramp): Pair<FloatArray, FloatArray> {
    val inset = startOffset.coerceIn(0.01f, 0.3f)
    val rise = ramp.ts(k).map { (inset + CENTER_FADE * it).coerceAtMost(0.5f) }.toFloatArray()
    val alphas = ramp.alphas(w)
    val fall = rise.reversedArray().map { 1f - it }.toFloatArray()
    return floatArrayOf(0f) + rise + fall + 1f to floatArrayOf(0f) + alphas + alphas.reversedArray() + 0f
  }

  // The center stops mirrored: each band is full from both edges inward and fades out toward the middle.
  private fun edgesStops(k: Int, startOffset: Float, w: Float, ramp: Ramp): Pair<FloatArray, FloatArray> {
    val inset = startOffset.coerceIn(0f, 0.3f)
    val fall = ramp.ts(k).reversedArray().map { (inset + CENTER_FADE * (1f - it)).coerceAtMost(0.5f) }.toFloatArray()
    val alphas = ramp.alphas(w).reversedArray()
    val rise = fall.reversedArray().map { 1f - it }.toFloatArray()
    return floatArrayOf(0f) + fall + rise + 1f to floatArrayOf(w) + alphas + alphas.reversedArray() + w
  }
}
