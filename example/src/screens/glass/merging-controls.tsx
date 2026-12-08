import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {
  LiquidGlassContainer,
  LiquidGlassView,
} from '@sbaiahmed1/react-native-blur';

import { NATIVE_GLASS_CONTAINER } from '@/ui/glass-support';
import { cell, Group } from '@/ui/group';
import { Section } from '@/ui/screen';
import { Segmented } from '@/ui/segmented';
import { useTheme } from '@/ui/theme';

import { MapLayer } from './map-hero';

const BUTTONS = [
  { label: 'Locate', ios: 'location.fill', md: 'my_location' },
  { label: 'Layers', ios: 'square.3.layers.3d', md: 'layers' },
  { label: 'Compass', ios: 'safari.fill', md: 'explore' },
] as const;

/** Merge distance of the container. */
export const MERGE_SPACING = 24;

type Scale = { size: number; apart: number; spacing: number };

/** The Glass tab's buttons, and the larger ones a film shows. */
export const SCALES = {
  tab: { size: 52, apart: 40, spacing: MERGE_SPACING },
  film: { size: 76, apart: 60, spacing: 36 },
} as const satisfies Record<string, Scale>;

function MapButton({
  index,
  progress,
  scale,
}: {
  index: number;
  progress: SharedValue<number>;
  scale: Scale;
}) {
  const t = useTheme();
  const button = BUTTONS[index] ?? BUTTONS[0];
  const side = index - 1;
  const { size, apart } = scale;
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: side * apart * (1 - progress.get()) }],
  }));
  return (
    <Animated.View style={slide}>
      <LiquidGlassView
        glassType="regular"
        reducedTransparencyFallbackColor={t.colors.surface}
        accessibilityRole="button"
        accessibilityLabel={button.label}
        style={[
          styles.button,
          { width: size, height: size, borderRadius: size / 2 },
        ]}
      >
        <SymbolView
          name={
            { ios: button.ios, android: button.md, web: button.md } as never
          }
          size={Math.round(size * 0.38)}
          tintColor={t.colors.text}
        />
      </LiquidGlassView>
    </Animated.View>
  );
}

/** Three glass map buttons that slide together and merge into one bar as `progress` goes from 0 to 1. */
export function MergingControls({
  progress,
  scale = SCALES.tab,
}: {
  progress: SharedValue<number>;
  scale?: Scale;
}) {
  return (
    <LiquidGlassContainer spacing={scale.spacing} style={styles.row}>
      {BUTTONS.map((b, i) => (
        <MapButton key={b.label} index={i} progress={progress} scale={scale} />
      ))}
    </LiquidGlassContainer>
  );
}

type Layout = 'apart' | 'together';

/** LiquidGlassContainer in the Glass tab: map buttons that merge when they meet. */
export function MergingSection() {
  const t = useTheme();
  const progress = useSharedValue(0);
  const [layout, setLayout] = useState<Layout>('apart');
  const choose = (next: Layout) => {
    setLayout(next);
    progress.set(withTiming(next === 'together' ? 1 : 0, { duration: 600 }));
  };
  return (
    <Section title="LiquidGlassContainer" badge="iOS 26">
      <View style={styles.stage}>
        <MapLayer zoom={1.25} />
        <View style={styles.dock}>
          <MergingControls progress={progress} />
        </View>
      </View>
      <Group>
        <Segmented
          label="Buttons"
          value={layout}
          options={['apart', 'together'] as const}
          onChange={choose}
        />
        <View style={cell.column}>
          <Text style={[t.font.footnote, { color: t.colors.textMuted }]}>
            {NATIVE_GLASS_CONTAINER
              ? `Glass views closer than ${MERGE_SPACING} points blend into one shape.`
              : 'Merging needs iOS 26. Here each button draws its own glass.'}
          </Text>
        </View>
      </Group>
    </Section>
  );
}

const styles = StyleSheet.create({
  stage: { height: 220, borderRadius: 24, overflow: 'hidden' },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 24,
    alignItems: 'center',
  },
  row: { flexDirection: 'row' },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
