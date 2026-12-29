// The blur iOS draws at each point of a ProgressiveBlurView, read from
// ios/Views/VariableBlurView.swift. The view sets the private variableBlur
// filter's inputRadius to blurAmount (setupVariableBlur, with no cap) and its
// inputMaskImage to a gradient whose alpha scales that radius. The gradient is
// a CGGradient with straight segments between its stops: 13 stops across the
// fade for the edge directions (makeEdgeGradientImage, steps = 12) and 9 across
// each 20% fade for the two centre directions (makeCenterGradientImage,
// steps = 8).

/**
 * Gaussian sigma in pt per unit of the filter's radius. The source does not
 * say it: the filter is private. The Android backend was fitted to "about 2 pt
 * of sigma per unit" (ProgressiveBands.DP_PER_AMOUNT). The native captures of
 * iOS 27.3 read 1.91 with the fit of sigma.mjs: a least-squares fit over the
 * 543 rows of 13 captures whose edge profile fits inside the view, at amounts
 * 10 to 80 (ios-capture.mjs). The filter's kernel has heavier tails than a
 * Gaussian, so a fit over a wider window reads closer to 2.
 */
export const SIGMA_PER_AMOUNT = 1.91;

/** VariableBlurFadeCurve.alpha: t is 0 at the clear edge and 1 at the plateau. */
export function fadeAlpha(curve, t) {
  return curve === 'smooth' ? t * t * (3 - 2 * t) : t * t * t;
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** The stops of the mask as [location, alpha], location 0 at the top or left of the view. */
export function iosMaskStops(direction, startOffset, curve) {
  const stops = [];
  if (
    direction === 'blurredCenterClearTopAndBottom' ||
    direction === 'blurredTopAndBottomClearCenter'
  ) {
    const blurredEdges = direction === 'blurredTopAndBottomClearCenter';
    const startEdge = Math.max(
      Math.min(startOffset, 0.3),
      blurredEdges ? 0 : 0.01
    );
    const outer = blurredEdges ? 1 : 0;
    const steps = 8;
    stops.push([0, outer]);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      stops.push([
        startEdge + 0.2 * t,
        fadeAlpha(curve, blurredEdges ? 1 - t : t),
      ]);
    }
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      stops.push([
        0.8 - startEdge + 0.2 * t,
        fadeAlpha(curve, blurredEdges ? t : 1 - t),
      ]);
    }
    stops.push([1, outer]);
    return stops;
  }
  const offset = clamp(startOffset, 0, 1);
  const fade = 1 - offset;
  const steps = 12;
  // From the blurred edge: a plateau of `offset`, then the fade to the clear edge.
  stops.push([0, 1]);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    stops.push([offset + fade * t, fadeAlpha(curve, 1 - t)]);
  }
  const fromEnd =
    direction === 'blurredBottomClearTop' ||
    direction === 'blurredRightToClearLeft';
  return fromEnd
    ? stops.map(([at, alpha]) => [1 - at, alpha]).reverse()
    : stops;
}

/** The mask alpha at `position`, 0 at the top or left of the view and 1 at the other side. */
export function iosMaskAlpha(direction, startOffset, curve, position) {
  const stops = iosMaskStops(direction, startOffset, curve);
  const p = clamp(position, 0, 1);
  let alpha = stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [a0, v0] = stops[i - 1];
    const [a1, v1] = stops[i];
    if (p >= a0 && a1 > a0 && p <= a1)
      return v0 + ((v1 - v0) * (p - a0)) / (a1 - a0);
    if (p >= a1) alpha = v1;
  }
  return alpha;
}

/** The sigma in pt that iOS draws at `position` of a view with these props. */
export function iosSigma({ amount, direction, offset, curve }, position) {
  if (!(amount > 0)) return 0;
  return (
    SIGMA_PER_AMOUNT * amount * iosMaskAlpha(direction, offset, curve, position)
  );
}
