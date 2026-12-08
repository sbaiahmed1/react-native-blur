import type { SharedValue } from 'react-native-reanimated';

/** Native films have no docs stage around them, so nothing pauses them. */
export function useStagePlayback(_running: SharedValue<boolean>) {}
