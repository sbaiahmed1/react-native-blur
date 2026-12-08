import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Field } from './field';
import { SHAPES, useTheme } from './theme';

export type BackdropVariant = 'iris' | 'bands' | 'text';

const BANDS = [
  SHAPES.orange,
  SHAPES.yellow,
  SHAPES.green,
  SHAPES.blue,
  SHAPES.violet,
  SHAPES.pink,
];

const ARTICLE =
  'Materials let content show through, so people keep their place while a panel sits on top. A thin material shows more of what is behind it. A thick one keeps text easy to read over busy content. Pick the lightest one that keeps your labels readable.';

/** The app's iris field, sized to the stage, so blade edges cross the sharp and blurred halves. */
function Iris() {
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null
  );
  return (
    <View
      style={styles.fill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize({ width, height });
      }}
    >
      {size ? <Field name="iris" {...size} /> : null}
    </View>
  );
}

function Bands() {
  return (
    <>
      <View style={styles.bands}>
        {BANDS.map((color) => (
          <View key={color} style={[styles.band, { backgroundColor: color }]} />
        ))}
      </View>
      <Text style={styles.glyph}>Aa</Text>
      <View style={styles.dot} />
    </>
  );
}

function Article() {
  const t = useTheme();
  return (
    <View style={[styles.article, { backgroundColor: t.colors.bg }]}>
      <Text style={[t.font.title, { color: t.colors.text }]}>
        Reading over glass
      </Text>
      <Text style={[t.font.label, { color: t.colors.text }]}>{ARTICLE}</Text>
    </View>
  );
}

/** Designed color behind an effect, with sharp edges so the blur is easy to see. */
export function Backdrop({
  variant,
  children,
}: {
  variant: BackdropVariant;
  children?: ReactNode;
}) {
  return (
    <View style={styles.fill}>
      <View style={styles.fill} pointerEvents="none">
        {variant === 'iris' ? <Iris /> : null}
        {variant === 'bands' ? <Bands /> : null}
        {variant === 'text' ? <Article /> : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  bands: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
  },
  band: { flex: 1 },
  glyph: {
    position: 'absolute',
    left: 24,
    top: 64,
    fontSize: 96,
    lineHeight: 112,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  dot: {
    position: 'absolute',
    right: 40,
    top: 74,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: '#FFFFFF',
  },
  article: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    padding: 20,
    gap: 8,
  },
});
