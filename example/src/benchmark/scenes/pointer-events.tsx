import { useState, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  BlurView,
  LiquidGlassContainer,
  LiquidGlassView,
  ProgressiveBlurView,
  VibrancyView,
} from '@sbaiahmed1/react-native-blur';

type Mode = 'auto' | 'box-none' | 'none';
const MODES: readonly Mode[] = ['auto', 'box-none', 'none'];

// A tap on the right half lands on the blur or glass, so it reaches the counter only when the view lets it through.
export default function PointerEvents() {
  const [mode, setMode] = useState<Mode>('auto');
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.root}>
      <View style={styles.modes}>
        {MODES.map((m) => (
          <Pressable
            key={m}
            testID={`pe-mode-${m}`}
            accessibilityRole="button"
            accessibilityState={{ selected: m === mode }}
            onPress={() => setMode(m)}
            style={[styles.mode, m === mode && styles.modeOn]}
          >
            <Text style={[styles.label, m === mode && styles.labelOn]}>
              {m}
            </Text>
          </Pressable>
        ))}
      </View>
      <Row id="pe-blur">
        {(child) => (
          <BlurView
            testID="pe-blur"
            blurType="light"
            blurAmount={20}
            pointerEvents={mode}
            style={styles.cover}
          >
            {child}
          </BlurView>
        )}
      </Row>
      <Row id="pe-progressive">
        {(child) => (
          <ProgressiveBlurView
            testID="pe-progressive"
            blurType="light"
            blurAmount={20}
            pointerEvents={mode}
            style={styles.cover}
          >
            {child}
          </ProgressiveBlurView>
        )}
      </Row>
      <Row id="pe-glass">
        {(child) => (
          <LiquidGlassView
            testID="pe-glass"
            pointerEvents={mode}
            style={styles.cover}
          >
            {child}
          </LiquidGlassView>
        )}
      </Row>
      <Row id="pe-vibrancy">
        {(child) => (
          <VibrancyView
            testID="pe-vibrancy"
            blurType="light"
            pointerEvents={mode}
            style={styles.cover}
          >
            {child}
          </VibrancyView>
        )}
      </Row>
      <Row id="pe-container">
        {(child) => (
          <LiquidGlassContainer
            testID="pe-container"
            pointerEvents={mode}
            style={styles.cover}
          >
            {child}
          </LiquidGlassContainer>
        )}
      </Row>
      {/* A native text field inside the blur: with none it must not focus. */}
      <BlurView
        testID="pe-input"
        blurType="light"
        blurAmount={20}
        pointerEvents={mode}
        style={styles.inputRow}
      >
        <TextInput
          testID="pe-input-field"
          placeholder="Type here"
          style={styles.input}
        />
      </BlurView>
      {/* Android blur views always clip their children, so the probe is iOS only. */}
      {Platform.OS === 'ios' && <OverflowRow />}
    </ScrollView>
  );
}

// A child that hangs below a blur with overflow visible must still take its taps.
function OverflowRow() {
  const [taps, setTaps] = useState(0);
  return (
    <BlurView
      testID="pe-overflow"
      blurType="light"
      blurAmount={20}
      style={styles.overflowRow}
    >
      <Pressable
        testID="pe-overflow-child"
        onPress={() => setTaps((n) => n + 1)}
        style={[styles.child, styles.hanging]}
      >
        <Text style={styles.label}>{`below ${taps}`}</Text>
      </Pressable>
    </BlurView>
  );
}

function Row({
  id,
  children,
}: {
  id: string;
  children: (child: ReactNode) => ReactNode;
}) {
  const [behind, setBehind] = useState(0);
  const [inner, setInner] = useState(0);
  return (
    <View style={styles.row}>
      <Pressable
        testID={`${id}-behind`}
        onPress={() => setBehind((n) => n + 1)}
        style={styles.counter}
      >
        <Text style={styles.label}>{`behind ${behind}`}</Text>
      </Pressable>
      {children(
        <Pressable
          testID={`${id}-child`}
          onPress={() => setInner((n) => n + 1)}
          style={styles.child}
        >
          <Text style={styles.label}>{`child ${inner}`}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#f2f2f7' },
  root: { padding: 16, gap: 12 },
  modes: { flexDirection: 'row', gap: 8 },
  mode: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#ffffff',
  },
  modeOn: { backgroundColor: '#1c1c1e' },
  label: { fontSize: 16, fontWeight: '600', color: '#1c1c1e' },
  labelOn: { color: '#ffffff' },
  row: { height: 88, borderRadius: 16, overflow: 'hidden' },
  inputRow: {
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    padding: 8,
  },
  input: { fontSize: 16, paddingHorizontal: 8 },
  overflowRow: {
    height: 24,
    marginBottom: 44,
    borderRadius: 12,
    overflow: 'visible',
  },
  hanging: { position: 'absolute', top: 30, left: 16 },
  counter: {
    flex: 1,
    justifyContent: 'center',
    paddingLeft: 16,
    backgroundColor: '#ff9500',
  },
  cover: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    left: '50%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 8,
  },
  child: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#ffffffcc',
  },
});
