import { Stack, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BACKDROPS } from '@/calibrate/backdrops';
import { CalibrateFrame } from '@/calibrate/CalibrateScene';
import devScenes from '@/calibrate/scenes.dev.json';
import {
  SURROUND_COLORS,
  decodeSceneSpec,
  parseCode,
  parseSceneSpec,
} from '@/calibrate/scene-spec';
import type { SceneSpec } from '@/calibrate/scene-spec';
import {
  ColorSchemeOverride,
  useNativeColorScheme,
} from '@/ui/color-scheme-override';

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

function readScene(
  scene: string | undefined,
  encoded: string | undefined
): SceneSpec | string {
  try {
    if (encoded) return decodeSceneSpec(encoded);
    if (!scene) return 'Pass ?scene=<id> or ?spec=<base64url JSON>.';
    const found = (devScenes as unknown[]).find(
      (item) => (item as { id?: unknown }).id === scene
    );
    return found ? parseSceneSpec(found) : `No scene called ${scene}.`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const subscribeToNothing = () => () => {};

/**
 * False in the web export's HTML and while it hydrates, true from then on and
 * always on iOS and Android. The export is written without a query, so a
 * scene read from the query must not be in the first render.
 */
const useHydrated = (): boolean =>
  useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );

/**
 * One calibration scene for the web glass harness in scripts/web-glass:
 * `exampleapp://calibrate?scene=<id>` draws a scene of scenes.dev.json and
 * `?spec=<base64url JSON>` draws any scene. `&code=<0..65535>` sets the bits of
 * the strip under the frame, which tell a capture script what it is looking at,
 * and `&markers=0` hides the frame and the strip once the script has read them.
 */
export default function CalibrateScreen() {
  const params = useLocalSearchParams<{
    scene?: string;
    spec?: string;
    code?: string;
    markers?: string;
  }>();
  const scene = first(params.scene);
  const encoded = first(params.spec);
  const code = parseCode(first(params.code));
  const hydrated = useHydrated();
  const spec = readScene(scene, encoded);
  const insets = useSafeAreaInsets();
  // A link to another scene may push a second screen. Only the one in front
  // draws, so glass never piles up under it.
  const focused = useIsFocused();
  const scheme = hydrated && typeof spec !== 'string' ? spec.scheme : 'light';
  useNativeColorScheme(scheme);

  return (
    <ColorSchemeOverride value={scheme}>
      <View style={[styles.root, { backgroundColor: SURROUND_COLORS[scheme] }]}>
        {/* No status bar: a wide blur at the top of the scene would take in its
            clock, which no web page has. */}
        <Stack.Screen
          options={{
            headerShown: false,
            animation: 'none',
            statusBarHidden: true,
          }}
        />
        <View style={[styles.place, { top: Math.ceil(insets.top) }]}>
          {!focused || !hydrated ? null : typeof spec === 'string' ? (
            <Text style={styles.problem}>{spec}</Text>
          ) : (
            <CalibrateFrame
              key={`${encoded ?? scene}:${code}`}
              spec={spec}
              code={code}
              markers={first(params.markers) !== '0'}
              backdrops={BACKDROPS}
            />
          )}
        </View>
      </View>
    </ColorSchemeOverride>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  place: { position: 'absolute', left: 0 },
  problem: { color: '#8E8E93', fontSize: 15, margin: 24, maxWidth: 340 },
});
