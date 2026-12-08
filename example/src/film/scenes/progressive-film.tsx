import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProgressiveBlurView } from '@sbaiahmed1/react-native-blur';

import { LibraryRow, ROWS } from '@/screens/progressive/header-overlay';
import { useTheme } from '@/ui/theme';

import { loopListSets } from '../loop-list';
import type { FilmSceneProps } from '../scenes';

const HEADER = 150;

/** ProgressiveBlurView: a library list scrolling under a header that fades from blurred to clear. */
export function ProgressiveFilm({ phase }: FilmSceneProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [cycle, setCycle] = useState(0);
  const [height, setHeight] = useState(0);
  const top = insets.top + HEADER / 2;
  const { above, total } = loopListSets(height, top, cycle);
  const scroll = useAnimatedStyle(
    () => ({
      transform: [{ translateY: top - (above + phase.get()) * cycle }],
    }),
    [top, above, cycle]
  );
  return (
    <View
      style={[styles.root, { backgroundColor: t.colors.bg }]}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
    >
      <Animated.View style={[styles.list, scroll]}>
        {Array.from({ length: total }, (_, i) => (
          <View
            key={i}
            style={styles.set}
            onLayout={
              i === 0 ? (e) => setCycle(e.nativeEvent.layout.height) : undefined
            }
          >
            {ROWS.map((row) => (
              <LibraryRow key={row.title} row={row} />
            ))}
          </View>
        ))}
      </Animated.View>
      <ProgressiveBlurView
        direction="blurredTopClearBottom"
        startOffset={0.3}
        blurType="dark"
        blurAmount={30}
        reducedTransparencyFallbackColor={t.colors.surface}
        style={[styles.header, { height: insets.top + HEADER }]}
      />
      <View
        style={[styles.titleRow, { top: insets.top + 12 }]}
        pointerEvents="none"
      >
        <Text style={[t.font.largeTitle, { color: t.colors.text }]}>
          Library
        </Text>
        <Text style={[t.font.label, { color: t.colors.accent }]}>Edit</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  list: { paddingHorizontal: 20 },
  set: { gap: 16, paddingBottom: 16 },
  header: { position: 'absolute', top: 0, left: 0, right: 0 },
  titleRow: {
    position: 'absolute',
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
});
