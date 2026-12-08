import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { VibrancyCard } from '@/screens/blur/vibrancy-section';

import { FilmField } from '../film-field';
import type { FilmSceneProps } from '../scenes';

/** VibrancyView: the focus modes over the drifting field. */
export function VibrancyFilm({ phase }: FilmSceneProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <FilmField phase={phase} />
      <View
        style={[
          styles.center,
          { paddingTop: insets.top, paddingBottom: insets.bottom },
        ]}
      >
        <VibrancyCard />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: 16 },
});
