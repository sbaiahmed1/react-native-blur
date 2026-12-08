import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

import { IrisDisc } from '@/ui/field';
import { useTheme } from '@/ui/theme';

import { filmIris } from './iris-geometry';

/** Each blade overlaps the next, the last one the first, so only a full turn brings every overlap back to the same blade on top and closes the loop seamlessly. */
const TURN_DEG = 360;

/** The iris behind a film, covering the screen and turning a full turn per loop like an aperture. Iris always, whatever the backdrop picked in the app. */
export function FilmField({ phase }: { phase: SharedValue<number> }) {
  const t = useTheme();
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null
  );
  const iris = size ? filmIris(size.width, size.height) : null;
  const turn = useAnimatedStyle(() => ({
    transform: [{ rotate: `${phase.get() * TURN_DEG}deg` }],
  }));
  return (
    <View
      style={styles.clip}
      pointerEvents="none"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize({ width, height });
      }}
    >
      {iris ? (
        <Animated.View
          style={[
            styles.disc,
            {
              left: iris.cx - iris.radius,
              top: iris.cy - iris.radius,
              width: iris.radius * 2,
              height: iris.radius * 2,
            },
            turn,
          ]}
        >
          <IrisDisc
            colors={t.field}
            radius={iris.radius}
            opening={iris.opening}
            round={false}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  disc: { position: 'absolute' },
});
