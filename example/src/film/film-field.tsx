import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

import { Field } from '@/ui/field';

const PAD = 96;

/** The iris blades repeat every half turn, so a half turn per loop closes seamlessly. */
const TURN_DEG = 180;

/** Raises the iris so the card over the screen's middle sits on the blades, not the dark opening. */
const LIFT = 0.22;

/** The iris field behind a film, turning a half turn per loop like an aperture. Iris always, whatever the backdrop picked in the app. */
export function FilmField({ phase }: { phase: SharedValue<number> }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null
  );
  const lift = size ? -LIFT * size.height : 0;
  const turn = useAnimatedStyle(
    () => ({
      transform: [
        { translateY: lift },
        { rotate: `${phase.get() * TURN_DEG}deg` },
      ],
    }),
    [lift]
  );
  return (
    <View style={styles.clip} pointerEvents="none">
      <Animated.View
        style={[styles.oversized, turn]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setSize({ width, height });
        }}
      >
        {size ? <Field name="iris" {...size} /> : null}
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
