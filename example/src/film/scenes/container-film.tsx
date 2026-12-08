import { StyleSheet, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MapLayer } from '@/screens/glass/map-hero';
import { MergingControls, SCALES } from '@/screens/glass/merging-controls';

import type { FilmSceneProps } from '../scenes';

/** LiquidGlassContainer: map buttons sliding together and merging, then apart, once per loop. */
export function ContainerFilm({ phase }: FilmSceneProps) {
  const insets = useSafeAreaInsets();
  const progress = useDerivedValue(
    () => (1 - Math.cos(phase.get() * 2 * Math.PI)) / 2
  );
  return (
    <View style={styles.root}>
      <MapLayer zoom={1.25} pan={phase} />
      <View style={[styles.dock, { paddingBottom: insets.bottom }]}>
        <MergingControls progress={progress} scale={SCALES.film} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  dock: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
