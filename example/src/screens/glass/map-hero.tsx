import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LiquidGlassView } from '@sbaiahmed1/react-native-blur';

import { chipFill, useGlass } from '@/ui/glass-support';
import { useTheme } from '@/ui/theme';
import { useReduceTransparency } from '@/ui/use-reduce-transparency';

import { panReach, ZOOM } from './map-zoom';

const FILTERS = [
  {
    label: 'Coffee',
    ios: 'cup.and.saucer.fill',
    md: 'local_cafe',
    place: 'Harbor Coffee',
    detail: '4 min walk, open until 18:00',
  },
  {
    label: 'Parks',
    ios: 'tree.fill',
    md: 'park',
    place: 'Riverside Park',
    detail: '9 min walk, open all day',
  },
  {
    label: 'Transit',
    ios: 'tram.fill',
    md: 'tram',
    place: 'Central Station',
    detail: '6 min walk, next tram in 3 min',
  },
] as const;

const LIGHT_MAP = {
  land: '#ECE8DF',
  park: '#B7DDB0',
  water: '#9CCBF2',
  road: '#FFFFFF',
};
const DARK_MAP = {
  land: '#1D2026',
  park: '#1F3A2B',
  water: '#183553',
  road: '#3A3F48',
};

/** A city map drawn in views, tilted like a real map, panning on a closed path when given a clock. */
export function MapLayer({
  zoom,
  pan,
}: {
  zoom: number;
  pan?: SharedValue<number>;
}) {
  const t = useTheme();
  const c = t.dark ? DARK_MAP : LIGHT_MAP;
  const reach = panReach(zoom);
  const move = useAnimatedStyle(() => {
    const a = (pan?.get() ?? 0) * 2 * Math.PI;
    return {
      transform: [
        { translateX: reach * Math.sin(a) },
        { translateY: reach * (1 - Math.cos(a)) },
        { rotate: '-14deg' },
        { scale: zoom },
      ],
    };
  }, [zoom, reach]);
  return (
    <Animated.View
      style={[styles.layer, { backgroundColor: c.land }, move]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={[styles.park, { backgroundColor: c.park }]} />
      <View style={[styles.water, { backgroundColor: c.water }]} />
      {[30, 58].map((top) => (
        <View
          key={`h${top}`}
          style={[styles.minorH, { top: `${top}%`, backgroundColor: c.road }]}
        />
      ))}
      {[34, 70].map((left) => (
        <View
          key={`v${left}`}
          style={[styles.minorV, { left: `${left}%`, backgroundColor: c.road }]}
        />
      ))}
      <View style={[styles.majorH, { backgroundColor: c.road }]} />
      <View style={[styles.majorV, { backgroundColor: c.road }]} />
      <View style={[styles.routeH, { backgroundColor: t.colors.accent }]} />
      <View style={[styles.routeV, { backgroundColor: t.colors.accent }]} />
      <View style={[styles.pin, { backgroundColor: t.colors.accent }]} />
    </Animated.View>
  );
}

/** Glass map controls: filter chips, a zoom pill and a place card over a drawn map. `fullScreen` takes the whole screen, `pan` moves the map on a clock, `backdrop` replaces the map. */
export function MapHero({
  pan,
  fullScreen = false,
  backdrop,
}: {
  pan?: SharedValue<number>;
  fullScreen?: boolean;
  backdrop?: ReactNode;
} = {}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const top = fullScreen ? insets.top : 0;
  const bottom = fullScreen ? insets.bottom : 0;
  const reduce = useReduceTransparency();
  const glass = useGlass();
  const [filter, setFilter] = useState(0);
  const [zoom, setZoom] = useState(1.25);
  const place = FILTERS[filter] ?? FILTERS[0];
  const zoomBy = (by: number) =>
    setZoom((z) => Math.min(ZOOM.max, Math.max(ZOOM.min, z + by)));
  return (
    <View style={fullScreen ? styles.screen : styles.map}>
      {backdrop ?? <MapLayer zoom={zoom} pan={pan} />}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.chips, { top: 14 + top }]}
        contentContainerStyle={styles.chipRow}
      >
        {FILTERS.map((f, i) => {
          const selected = filter === i;
          const fill = chipFill(selected, glass, reduce);
          const color = fill === 'none' ? t.colors.text : '#FFFFFF';
          return (
            <LiquidGlassView
              key={f.label}
              glassType="regular"
              glassTintColor={fill === 'tint' ? t.colors.accent : undefined}
              reducedTransparencyFallbackColor={t.colors.surface}
              style={styles.chip}
            >
              {fill === 'solid' ? (
                <View
                  style={[
                    styles.fill,
                    { backgroundColor: t.colors.accentFill },
                  ]}
                />
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={f.label}
                accessibilityState={{ selected }}
                onPress={() => setFilter(i)}
                style={styles.chipPress}
              >
                <SymbolView
                  name={{ ios: f.ios, android: f.md, web: f.md } as never}
                  size={14}
                  tintColor={color}
                />
                <Text style={[t.font.footnote, styles.bold, { color }]}>
                  {f.label}
                </Text>
              </Pressable>
            </LiquidGlassView>
          );
        })}
      </ScrollView>
      <LiquidGlassView
        glassType="regular"
        reducedTransparencyFallbackColor={t.colors.surface}
        style={[styles.zoom, { top: 96 + top }]}
      >
        {[
          { label: 'Zoom in', ios: 'plus', md: 'add', by: ZOOM.step },
          { label: 'Zoom out', ios: 'minus', md: 'remove', by: -ZOOM.step },
        ].map((b) => {
          const disabled = b.by > 0 ? zoom >= ZOOM.max : zoom <= ZOOM.min;
          return (
            <Pressable
              key={b.label}
              accessibilityRole="button"
              accessibilityLabel={b.label}
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => zoomBy(b.by)}
              style={styles.zoomPress}
            >
              <SymbolView
                name={{ ios: b.ios, android: b.md, web: b.md } as never}
                size={18}
                tintColor={disabled ? t.colors.textMuted : t.colors.text}
              />
            </Pressable>
          );
        })}
      </LiquidGlassView>
      <LiquidGlassView
        glassType="regular"
        reducedTransparencyFallbackColor={t.colors.surface}
        style={[styles.place, { bottom: 14 + bottom }]}
      >
        <View
          style={[styles.badge, { backgroundColor: t.colors.accent }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <SymbolView
            name={{ ios: place.ios, android: place.md, web: place.md } as never}
            size={18}
            tintColor="#FFFFFF"
          />
        </View>
        <View style={styles.grow}>
          <Text style={[t.font.headline, { color: t.colors.text }]}>
            {place.place}
          </Text>
          <Text style={[t.font.footnote, { color: t.colors.text }]}>
            {place.detail}
          </Text>
        </View>
      </LiquidGlassView>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { height: 340, borderRadius: 28, overflow: 'hidden' },
  screen: { flex: 1, overflow: 'hidden' },
  layer: {
    position: 'absolute',
    left: '-30%',
    top: '-30%',
    width: '160%',
    height: '160%',
  },
  park: {
    position: 'absolute',
    left: '38%',
    top: '32%',
    width: '12%',
    height: '12%',
    borderRadius: 12,
  },
  water: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '64%',
    height: '10%',
  },
  minorH: { position: 'absolute', left: 0, right: 0, height: 5 },
  minorV: { position: 'absolute', top: 0, bottom: 0, width: 5 },
  majorH: { position: 'absolute', left: 0, right: 0, top: '47%', height: 12 },
  majorV: { position: 'absolute', top: 0, bottom: 0, left: '55%', width: 12 },
  routeH: {
    position: 'absolute',
    left: '36%',
    width: '19.5%',
    top: '47%',
    marginTop: 3,
    height: 6,
    borderRadius: 3,
  },
  routeV: {
    position: 'absolute',
    left: '55%',
    marginLeft: 3,
    width: 6,
    top: '36%',
    height: '11.5%',
    borderRadius: 3,
  },
  pin: {
    position: 'absolute',
    left: '55%',
    top: '36%',
    width: 20,
    height: 20,
    marginLeft: -4,
    marginTop: -10,
    borderRadius: 10,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  chips: { position: 'absolute', left: 0, right: 0 },
  chipRow: { paddingHorizontal: 14, gap: 8 },
  chip: { height: 36, borderRadius: 18, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFill, borderRadius: 18 },
  chipPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  bold: { fontWeight: '600' },
  zoom: {
    position: 'absolute',
    right: 14,
    width: 44,
    borderRadius: 22,
    overflow: 'hidden',
  },
  zoomPress: { height: 48, alignItems: 'center', justifyContent: 'center' },
  place: {
    position: 'absolute',
    left: 14,
    right: 14,
    borderRadius: 24,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    overflow: 'hidden',
  },
  grow: { flex: 1 },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
