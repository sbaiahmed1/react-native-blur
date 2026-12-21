package com.sbaiahmed1.reactnativeblur

/** How the blur strength changes across a progressive fade, where t is 0 at the clear edge and 1 at the plateau. */
internal enum class FadeCurve {
  /** t^3, the curve of the iOS blur mask. */
  EASE_IN,

  /** t^2 (3 - 2t): flat at both ends and 0.5 in the middle. */
  SMOOTH;

  fun alpha(t: Float): Float = if (this == SMOOTH) t * t * (3f - 2f * t) else t * t * t

  /** The t at which [alpha] equals [y]. */
  fun inverse(y: Float): Float {
    val v = y.coerceIn(0f, 1f).toDouble()
    return if (this == SMOOTH) (0.5 - Math.sin(Math.asin(1.0 - 2.0 * v) / 3.0)).toFloat()
    else Math.cbrt(v).toFloat()
  }

  companion object {
    fun fromString(raw: String?): FadeCurve = if (raw.equals("smooth", ignoreCase = true)) SMOOTH else EASE_IN
  }
}
