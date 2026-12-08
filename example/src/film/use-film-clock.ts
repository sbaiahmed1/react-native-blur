import { useFrameCallback, useSharedValue } from 'react-native-reanimated';

import { FILM_HOLD_MS, FILM_LOOP_MS, filmPhase } from './timeline';

/** The film loop position, driven by the time since the scene's first frame. */
export function useFilmClock() {
  const phase = useSharedValue(0);
  useFrameCallback((frame) => {
    phase.set(filmPhase(frame.timeSinceFirstFrame, FILM_LOOP_MS, FILM_HOLD_MS));
  });
  return phase;
}
