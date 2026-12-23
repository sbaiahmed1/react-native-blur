package com.sbaiahmed1.reactnativeblur

/** How the blur strength changes across a progressive fade, where t is 0 at the clear edge and 1 at the plateau. */
internal enum class FadeCurve {
  /** t^3, the curve of the iOS blur mask. */
  EASE_IN,

  /** t^2 (3 - 2t): flat at both ends and 0.5 in the middle. */
  SMOOTH;

  fun alpha(t: Float): Float = when (this) {
    EASE_IN -> t * t * t
    SMOOTH -> t * t * (3f - 2f * t)
  }

  companion object {
    fun fromString(raw: String?): FadeCurve = if (raw.equals("smooth", ignoreCase = true)) SMOOTH else EASE_IN

    /** The t at which [SMOOTH] reaches [y]. EASE_IN needs no inverse: its bands keep the cube root spacing. */
    fun smoothInverse(y: Float): Float =
      (0.5 - Math.sin(Math.asin(1.0 - 2.0 * y.coerceIn(0f, 1f)) / 3.0)).toFloat()
  }
}
