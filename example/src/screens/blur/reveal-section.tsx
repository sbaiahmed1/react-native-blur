import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { BlurView } from '@sbaiahmed1/react-native-blur';

import { Section } from '@/ui/screen';
import { useTheme } from '@/ui/theme';

const AnimatedBlurView = Animated.createAnimatedComponent(BlurView);
const DURATION_MS = 600;
// Web blur props do not animate through Reanimated, so web switches with React state.
const ANIMATES = Platform.OS !== 'web';

/** A code under a blur that animates away on tap, on the UI thread. */
export function RevealSection() {
  const t = useTheme();
  const [shown, setShown] = useState(false);
  const progress = useSharedValue(0);

  const blurProps = useAnimatedProps(() => ({
    blurAmount: (1 - progress.get()) * 100,
  }));
  const coverStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.get() }));

  const toggle = () => {
    const next = !shown;
    setShown(next);
    progress.set(withTiming(next ? 1 : 0, { duration: DURATION_MS }));
  };

  const cover = (
    <Animated.View
      style={[styles.cover, ANIMATES ? coverStyle : { opacity: shown ? 0 : 1 }]}
    >
      <Text style={[t.font.headline, { color: t.colors.text }]}>
        Tap to reveal
      </Text>
    </Animated.View>
  );

  return (
    <Section title="Animated blur">
      <Pressable
        testID="reveal-card"
        accessibilityRole="button"
        accessibilityLabel={
          shown ? 'Hide the backup code' : 'Reveal the backup code'
        }
        onPress={toggle}
        style={[styles.card, { backgroundColor: t.colors.surface }]}
      >
        <Text style={[t.font.footnote, { color: t.colors.textMuted }]}>
          BACKUP CODE
        </Text>
        <Text style={[styles.code, { color: t.colors.text }]}>4829 1376</Text>
        {ANIMATES ? (
          <AnimatedBlurView
            testID="reveal-blur"
            blurType="regular"
            animatedProps={blurProps}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          >
            {cover}
          </AnimatedBlurView>
        ) : (
          <BlurView
            testID="reveal-blur"
            blurType="regular"
            blurAmount={shown ? 0 : 100}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          >
            {cover}
          </BlurView>
        )}
      </Pressable>
      <Text style={[t.font.footnote, { color: t.colors.text }]}>
        blurAmount animates through Reanimated without rendering the card again.
      </Text>
    </Section>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, padding: 20, gap: 6, overflow: 'hidden' },
  code: { fontSize: 40, fontWeight: '700', letterSpacing: 4 },
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#5e5ce633',
  },
});
