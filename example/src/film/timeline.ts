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

/** The longest frame the film counts. A longer gap means the page or app was hidden, and that time is not film time. */
export const FILM_MAX_FRAME_MS = 100;

/** The film time after one frame: it moves by the frame's length, at most `maxFrameMs`, and stands still while the film is paused. */
export function advanceFilm(
  elapsedMs: number,
  frameMs: number | null,
  running: boolean,
  maxFrameMs: number
): number {
  'worklet';
  if (!running) return elapsedMs;
  return elapsedMs + Math.min(frameMs ?? 0, maxFrameMs);
}
