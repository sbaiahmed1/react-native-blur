import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

import { ColorField } from '@/ui/field';

const PAD = 96;
const DRIFT = 64;

/** The color field behind a film, drifting on a figure eight that closes every loop. */
export function FilmField({ phase }: { phase: SharedValue<number> }) {
  const drift = useAnimatedStyle(() => {
    const a = phase.get() * 2 * Math.PI;
    return {
      transform: [
        { translateX: DRIFT * Math.sin(a) },
        { translateY: DRIFT * 0.6 * Math.sin(2 * a) },
      ],
    };
  });
  return (
    <View style={styles.clip} pointerEvents="none">
      <Animated.View style={[styles.oversized, drift]}>
        <ColorField />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  oversized: {
    position: 'absolute',
    top: -PAD,
    right: -PAD,
    bottom: -PAD,
    left: -PAD,
  },
});
