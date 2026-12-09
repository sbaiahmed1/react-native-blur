import {
  BlurSwitch,
  BlurView,
  LiquidGlassContainer,
  LiquidGlassView,
  ProgressiveBlurView,
  VibrancyView,
  isLiquidGlassAvailable,
} from '@sbaiahmed1/react-native-blur';
import { StyleSheet, Text, View } from 'react-native';

// Every public component, so the build type checks, bundles and links them all.
export default function App() {
  return (
    <View style={styles.fill}>
      <BlurView blurType="light" blurAmount={20} style={styles.row}>
        <Text>{isLiquidGlassAvailable() ? 'Liquid Glass' : 'Blur'}</Text>
      </BlurView>
      <ProgressiveBlurView
        blurType="regular"
        blurAmount={30}
        direction="blurredTopClearBottom"
        style={styles.row}
      />
      <VibrancyView blurType="systemMaterial" style={styles.row}>
        <Text>Vibrancy</Text>
      </VibrancyView>
      <LiquidGlassContainer spacing={10} style={styles.row}>
        <LiquidGlassView glassType="regular" style={styles.row} />
      </LiquidGlassContainer>
      <BlurSwitch value={false} onValueChange={() => {}} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { height: 80 },
});
