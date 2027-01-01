import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import {
  VibrancyView,
  type BlurType,
  type VibrancyEffectStyle,
} from '@sbaiahmed1/react-native-blur';

import { BLUR_TYPES } from '@/constants/blur';
import { Chips } from '@/ui/chips';
import { Playground } from '@/ui/playground';
import { Slider } from '@/ui/slider';
import { toSnippet } from '@/ui/snippet';
import { useTheme } from '@/ui/theme';

/** 'none' leaves the prop out. */
const EFFECT_STYLES = [
  'none',
  'label',
  'secondaryLabel',
  'tertiaryLabel',
  'quaternaryLabel',
  'fill',
  'secondaryFill',
  'tertiaryFill',
  'separator',
] as const satisfies readonly (VibrancyEffectStyle | 'none')[];

const ICONS = [
  { ios: 'moon.fill', md: 'bedtime' },
  { ios: 'briefcase.fill', md: 'work' },
  { ios: 'bed.double.fill', md: 'hotel' },
] as const;

const DEFAULTS = { blurType: 'xlight', blurAmount: 10 };

/** Text and icons for the label styles, shapes for the fill styles and a thin line for separator. */
function Sample() {
  const t = useTheme();
  const color = t.colors.text;
  return (
    <>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={[t.font.title, { color }]}>Vibrancy</Text>
          <Text style={[t.font.body, { color }]}>Text and icons</Text>
        </View>
        {ICONS.map((icon) => (
          <SymbolView
            key={icon.ios}
            name={{ ios: icon.ios, android: icon.md, web: icon.md } as never}
            size={28}
            tintColor={color}
          />
        ))}
      </View>
      <View style={[styles.line, { backgroundColor: color }]} />
      <View style={styles.row}>
        <View style={[styles.bar, { backgroundColor: color }]} />
        <View style={[styles.circle, { backgroundColor: color }]} />
      </View>
    </>
  );
}

export default function VibrancyPlayground() {
  const [effectStyle, setEffectStyle] =
    useState<(typeof EFFECT_STYLES)[number]>('none');
  const [blurType, setBlurType] = useState<BlurType>('systemMaterial');
  const [blurAmount, setBlurAmount] = useState(100);
  const style = effectStyle === 'none' ? undefined : effectStyle;

  return (
    <Playground
      notice={
        Platform.OS === 'ios'
          ? undefined
          : 'effectStyle is iOS only. VibrancyView draws a regular BlurView here.'
      }
      preview={
        <VibrancyView
          blurType={blurType}
          blurAmount={blurAmount}
          effectStyle={style}
          style={styles.card}
        >
          <Sample />
        </VibrancyView>
      }
      controls={[
        <Chips
          key="style"
          label="effectStyle"
          value={effectStyle}
          options={EFFECT_STYLES}
          onChange={setEffectStyle}
        />,
        <Chips
          key="type"
          label="blurType"
          value={blurType}
          options={BLUR_TYPES}
          onChange={setBlurType}
        />,
        <Slider
          key="amount"
          label="blurAmount"
          value={blurAmount}
          min={0}
          max={100}
          onChange={setBlurAmount}
        />,
      ]}
      code={toSnippet(
        'VibrancyView',
        { blurType, blurAmount, effectStyle: style },
        DEFAULTS
      )}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    top: 20,
    right: 20,
    bottom: 20,
    left: 20,
    borderRadius: 24,
    padding: 20,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  line: { height: 1 },
  bar: { flex: 1, height: 64, borderRadius: 16 },
  circle: { width: 64, height: 64, borderRadius: 32 },
});
