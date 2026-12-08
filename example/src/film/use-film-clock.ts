import { useFrameCallback, useSharedValue } from 'react-native-reanimated';

import { filmPhase } from './timeline';

/** The film loop position, driven by the time since the scene's first frame. */
export function useFilmClock() {
  const phase = useSharedValue(0);
  useFrameCallback((frame) => {
    phase.set(filmPhase(frame.timeSinceFirstFrame));
  });
  return phase;
}
