import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

import { filmStaticParams, isFilmSceneId, type FilmSceneId } from '@/film/ids';
import { FILM_SCENES } from '@/film/scenes';
import { useFilmClock } from '@/film/use-film-clock';
import {
  ColorSchemeOverride,
  useNativeColorScheme,
} from '@/ui/color-scheme-override';

export function generateStaticParams() {
  return filmStaticParams();
}

/** One component on a looping clock, full screen and dark, for the website's recordings. */
export default function FilmScreen() {
  const { scene } = useLocalSearchParams<{ scene: string }>();
  useNativeColorScheme('dark');
  if (!isFilmSceneId(scene)) {
    return (
      <View style={styles.root}>
        <Text style={styles.missing}>No film called {String(scene)}.</Text>
      </View>
    );
  }
  return (
    <ColorSchemeOverride value="dark">
      <Film id={scene} />
    </ColorSchemeOverride>
  );
}

function Film({ id }: { id: FilmSceneId }) {
  const phase = useFilmClock();
  const { Component } = FILM_SCENES[id];
  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <Component phase={phase} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  missing: { color: '#F5F5F7', fontSize: 17, margin: 24 },
});
