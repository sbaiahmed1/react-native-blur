import {
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';

import {
  advanceFilm,
  FILM_HOLD_MS,
  FILM_LOOP_MS,
  FILM_MAX_FRAME_MS,
  filmPhase,
} from './timeline';
import { useStagePlayback } from './use-stage-playback';

/** The film loop position, driven by the film time since the scene's first frame. It starts held under reduced motion, then plays and pauses when the docs stage around it says so. */
export function useFilmClock() {
  const phase = useSharedValue(0);
  const elapsed = useSharedValue(0);
  const reduced = useReducedMotion();
  const running = useSharedValue(!reduced);
  useStagePlayback(running);
  useFrameCallback((frame) => {
    const time = advanceFilm(
      elapsed.get(),
      frame.timeSincePreviousFrame,
      running.get(),
      FILM_MAX_FRAME_MS
    );
    elapsed.set(time);
    phase.set(filmPhase(time, FILM_LOOP_MS, FILM_HOLD_MS));
  });
  return phase;
}
