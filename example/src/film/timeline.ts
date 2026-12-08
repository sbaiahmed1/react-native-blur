/** Length of one film loop, the clip length on the website. */
export const FILM_LOOP_MS = 6000;

/** Stillness before the loop starts, so a recording can find the loop start. */
export const FILM_HOLD_MS = 1000;

/** Position in the loop, 0 to 1, after `elapsedMs` since the scene's first frame. No defaults: a worklet cannot read module constants from a default parameter. */
export function filmPhase(
  elapsedMs: number,
  loopMs: number,
  holdMs: number
): number {
  'worklet';
  if (elapsedMs < holdMs) return 0;
  return ((elapsedMs - holdMs) % loopMs) / loopMs;
}
