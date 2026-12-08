import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NowPlaying } from '@/screens/blur/now-playing';

import { FilmField } from '../film-field';
import type { FilmSceneProps } from '../scenes';

/** BlurView: the now playing card over the drifting field. */
export function BlurFilm({ phase }: FilmSceneProps) {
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
        <NowPlaying />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: 16 },
});
