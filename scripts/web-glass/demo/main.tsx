// The trial page's demo: the library's real web components over a scrolling
// scene, with controls for every LiquidGlassView prop.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  BlurView,
  LiquidGlassContainer,
  LiquidGlassView,
  ProgressiveBlurView,
  isLiquidGlassAvailable,
} from '@sbaiahmed1/react-native-blur';
import type { GlassType } from '@sbaiahmed1/react-native-blur';

type Scene = 'sunset' | 'article' | 'grid';
type Draw = 'lens' | 'before';

interface DemoState {
  glassType: GlassType;
  tint: string;
  opacity: number;
  radius: number;
  interactive: boolean;
  scene: Scene;
  draw: Draw;
  lensX: number;
  lensY: number;
  /** The gap between the three round buttons, in px. Negative overlaps them. */
  mergeGap: number;
  /** The `spacing` of the LiquidGlassContainer around them. */
  mergeSpacing: number;
}

const START: DemoState = {
  glassType: 'clear',
  tint: 'clear',
  opacity: 1,
  radius: 34,
  interactive: true,
  scene: 'sunset',
  draw: 'lens',
  lensX: 0.5,
  lensY: 0.34,
  mergeGap: 10,
  mergeSpacing: 24,
};

const ACTIONS = ['+', '♥', '↗'];
const MERGE_APART = 40;

const TINTS: Array<[string, string]> = [
  ['clear', 'None'],
  ['#007AFF', 'Blue'],
  ['#34C759', 'Green'],
  ['#FF9500', 'Orange'],
  ['#FF2D55', 'Pink'],
  ['#000000', 'Black'],
];

interface Hot {
  data?: Partial<DemoState>;
  snapshot?: (read: () => unknown) => void;
  ready?: (start: (data: Partial<DemoState>) => void) => void;
}
const hot = (globalThis as { claude?: { hot?: Hot } }).claude?.hot;

/** What 7.0.0 drew for LiquidGlassView on the web: a strong blur under a light tint. */
function BeforeGlass({
  tint,
  opacity,
  style,
  children,
}: {
  tint: string;
  opacity: number;
  style: object;
  children?: React.ReactNode;
}) {
  const overlay =
    tint === 'clear'
      ? undefined
      : `${tint}${Math.round(opacity * 0.35 * 255)
          .toString(16)
          .padStart(2, '0')}`;
  return (
    <BlurView
      blurType="regular"
      blurAmount={70}
      overlayColor={overlay}
      style={style}
    >
      {children}
    </BlurView>
  );
}

function Glass({
  state,
  style,
  children,
}: {
  state: DemoState;
  style: object;
  children?: React.ReactNode;
}) {
  if (state.draw === 'before') {
    return (
      <BeforeGlass tint={state.tint} opacity={state.opacity} style={style}>
        {children}
      </BeforeGlass>
    );
  }
  return (
    <LiquidGlassView
      glassType={state.glassType}
      glassTintColor={state.tint}
      glassOpacity={state.opacity}
      isInteractive={state.interactive}
      style={style}
    >
      {children}
    </LiquidGlassView>
  );
}

const STRIPES = ['#19c2c9', '#ffffff', '#2a1670', '#ffc24a', '#e0457b'];

function SunsetScene() {
  return (
    <View style={styles.sunset}>
      <View style={styles.sun} />
      <Text style={styles.sunsetTitle}>Liquid{'\n'}Glass</Text>
      {STRIPES.map((color, index) => (
        <View
          key={color}
          style={[
            styles.stripe,
            { backgroundColor: color, top: 330 + index * 46 },
          ]}
        />
      ))}
      <View style={styles.cards}>
        {[
          'Refraction',
          'Dispersion',
          'Rim light',
          'Merging',
          'Tint',
          'Press',
        ].map((label, index) => (
          <View
            key={label}
            style={[
              styles.card,
              { backgroundColor: index % 2 ? '#1b0d3a' : '#fff6e5' },
            ]}
          >
            <Text
              style={[
                styles.cardTitle,
                { color: index % 2 ? '#ffc24a' : '#2a1700' },
              ]}
            >
              {label}
            </Text>
            <Text
              style={[
                styles.cardBody,
                { color: index % 2 ? '#d9cdf7' : '#5b4630' },
              ]}
            >
              Scroll this under the glass and watch the rim bend it.
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const ARTICLE =
  'Glass on iOS 26 is a lens. Near its edge the surface curves, so what lies behind is bent toward the middle and appears squeezed and mirrored in a thin band. Red and blue bend by different amounts, which leaves a faint colour fringe. A bright line runs along the rim where the bevel catches the light. ';

function ArticleScene() {
  return (
    <View style={styles.article}>
      <Text style={styles.articleTitle}>Reading through glass</Text>
      {Array.from({ length: 9 }, (_, index) => (
        <Text key={index} style={styles.articleBody}>
          {ARTICLE}
        </Text>
      ))}
    </View>
  );
}

function GridScene() {
  return (
    <View style={styles.gridScene}>
      <Text style={styles.gridTitle}>20 px grid</Text>
    </View>
  );
}

function Demo({ start }: { start: Partial<DemoState> }) {
  const [state, setState] = useState<DemoState>({ ...START, ...start });
  const set = useCallback(
    (patch: Partial<DemoState>) => setState((s) => ({ ...s, ...patch })),
    []
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  useEffect(() => {
    hot?.snapshot?.(() => stateRef.current);
  }, []);

  // The loose lens follows the pointer while it is dragged.
  const stageRef = useRef<View>(null);
  const dragging = useRef(false);
  const moveLens = (event: { clientX: number; clientY: number }) => {
    const stage = stageRef.current as unknown as {
      getBoundingClientRect(): {
        left: number;
        top: number;
        width: number;
        height: number;
      };
    } | null;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    set({
      lensX: Math.min(
        Math.max((event.clientX - rect.left) / rect.width, 0.2),
        0.8
      ),
      lensY: Math.min(
        Math.max((event.clientY - rect.top) / rect.height, 0.12),
        0.8
      ),
    });
  };
  const lensHandlers = {
    onPointerDown: (event: any) => {
      dragging.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event: any) => {
      if (dragging.current) moveLens(event.nativeEvent ?? event);
    },
    onPointerUp: () => {
      dragging.current = false;
    },
    onPointerCancel: () => {
      dragging.current = false;
    },
  };

  // The round buttons move by a transform set on the element, with no render,
  // as an animation library moves them.
  const actionRefs = useRef<Array<{ style: { transform: string } } | null>>([]);
  const gapRef = useRef(state.mergeGap);
  const playing = useRef(0);
  const placeActions = (gap: number) => {
    gapRef.current = gap;
    actionRefs.current.forEach((element, index) => {
      if (element) {
        element.style.transform = `translateX(${(index - 1) * gap}px)`;
      }
    });
  };
  useEffect(() => {
    cancelAnimationFrame(playing.current);
    placeActions(state.mergeGap);
  }, [state.mergeGap]);
  const playActions = () => {
    cancelAnimationFrame(playing.current);
    const from = gapRef.current;
    const to = from > MERGE_APART / 2 ? 0 : MERGE_APART;
    const started = performance.now();
    const step = (now: number) => {
      const t = Math.min((now - started) / 600, 1);
      const eased = t * t * (3 - 2 * t);
      placeActions(from + (to - from) * eased);
      if (t < 1) playing.current = requestAnimationFrame(step);
      else set({ mergeGap: to });
    };
    playing.current = requestAnimationFrame(step);
  };

  const real = isLiquidGlassAvailable();
  const lensStyle = {
    position: 'absolute' as const,
    left: `${state.lensX * 100}%`,
    top: `${state.lensY * 100}%`,
    width: 190,
    height: 120,
    marginLeft: -95,
    marginTop: -60,
    borderRadius: Math.min(state.radius, 60),
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    cursor: 'grab',
    touchAction: 'none',
    userSelect: 'none',
  };

  return (
    <div className="trial">
      <div className="stage-wrap">
        <View ref={stageRef} style={styles.stage}>
          <ScrollView
            style={StyleSheet.absoluteFill}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {state.scene === 'sunset' ? (
              <SunsetScene />
            ) : state.scene === 'article' ? (
              <ArticleScene />
            ) : (
              <GridScene />
            )}
          </ScrollView>

          <ProgressiveBlurView
            blurType="regular"
            blurAmount={12}
            direction="blurredTopClearBottom"
            style={styles.topFade}
          />

          <Glass state={state} style={styles.titlePill}>
            <Text style={styles.pillText}>Today</Text>
          </Glass>

          <View {...lensHandlers} style={lensStyle as object}>
            <Glass
              state={state}
              style={{
                ...StyleSheet.absoluteFillObject,
                borderRadius: Math.min(state.radius, 60),
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={styles.lensText}>Drag me</Text>
            </Glass>
          </View>

          <LiquidGlassContainer
            spacing={state.mergeSpacing}
            style={styles.actions}
          >
            {ACTIONS.map((glyph, index) => (
              <View
                key={glyph}
                ref={(element) => {
                  actionRefs.current[index] = element as never;
                }}
              >
                <Glass state={state} style={styles.action}>
                  <Text style={styles.actionText}>{glyph}</Text>
                </Glass>
              </View>
            ))}
          </LiquidGlassContainer>

          <Glass state={state} style={styles.tabBar}>
            {['Home', 'Search', 'Library', 'You'].map((tab, index) => (
              <View key={tab} style={styles.tab}>
                <View
                  style={[styles.tabDot, index === 0 && styles.tabDotActive]}
                />
                <Text style={styles.tabText}>{tab}</Text>
              </View>
            ))}
          </Glass>
        </View>
      </div>

      <form className="controls" onSubmit={(event) => event.preventDefault()}>
        <p
          className={`route ${real ? 'route-real' : 'route-floor'}`}
          id="route"
        >
          {real
            ? 'This browser draws the refracting lens.'
            : 'This browser draws the blur fallback. The lens runs in Chrome, Edge and other Chromium browsers today.'}
        </p>

        <fieldset>
          <legend>Drawn by</legend>
          <div className="seg">
            {(
              [
                ['lens', 'New glass'],
                ['before', '7.0.0 blur'],
              ] as Array<[Draw, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={state.draw === value}
                onClick={() => set({ draw: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>glassType</legend>
          <div className="seg">
            {(['clear', 'regular'] as GlassType[]).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={state.glassType === value}
                onClick={() => set({ glassType: value })}
              >
                {value}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>glassTintColor</legend>
          <div className="swatches">
            {TINTS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="swatch"
                aria-pressed={state.tint === value}
                aria-label={label}
                title={label}
                style={{
                  background: value === 'clear' ? 'transparent' : value,
                }}
                onClick={() => set({ tint: value })}
              />
            ))}
          </div>
        </fieldset>

        <label className="field" htmlFor="opacity">
          <span>
            glassOpacity <output>{state.opacity.toFixed(2)}</output>
          </span>
          <input
            id="opacity"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={state.opacity}
            onChange={(event) => set({ opacity: Number(event.target.value) })}
          />
        </label>

        <label className="field" htmlFor="radius">
          <span>
            borderRadius of the loose lens <output>{state.radius}</output>
          </span>
          <input
            id="radius"
            type="range"
            min="0"
            max="60"
            step="2"
            value={state.radius}
            onChange={(event) => set({ radius: Number(event.target.value) })}
          />
        </label>

        <label className="check" htmlFor="interactive">
          <input
            id="interactive"
            type="checkbox"
            checked={state.interactive}
            onChange={(event) => set({ interactive: event.target.checked })}
          />
          <span>isInteractive (press the glass)</span>
        </label>

        <fieldset>
          <legend>LiquidGlassContainer (the three round buttons)</legend>
          <label className="field" htmlFor="merge-gap">
            <span>
              gap between the buttons <output>{state.mergeGap}</output>
            </span>
            <input
              id="merge-gap"
              type="range"
              min="-20"
              max="48"
              step="1"
              value={state.mergeGap}
              onChange={(event) => set({ mergeGap: Number(event.target.value) })}
            />
          </label>
          <label className="field" htmlFor="merge-spacing">
            <span>
              spacing <output>{state.mergeSpacing}</output>
            </span>
            <input
              id="merge-spacing"
              type="range"
              min="0"
              max="40"
              step="1"
              value={state.mergeSpacing}
              onChange={(event) =>
                set({ mergeSpacing: Number(event.target.value) })
              }
            />
          </label>
          <div className="seg">
            <button type="button" id="merge-play" onClick={playActions}>
              {state.mergeGap > MERGE_APART / 2
                ? 'Slide together'
                : 'Slide apart'}
            </button>
          </div>
        </fieldset>

        <fieldset>
          <legend>Behind the glass</legend>
          <div className="seg">
            {(
              [
                ['sunset', 'Colour'],
                ['article', 'Text'],
                ['grid', 'Grid'],
              ] as Array<[Scene, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={state.scene === value}
                onClick={() => set({ scene: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      </form>
    </div>
  );
}

const mount = (data: Partial<DemoState>) => {
  const root = document.getElementById('demo');
  if (root) createRoot(root).render(<Demo start={data ?? {}} />);
};
if (hot?.ready) hot.ready(mount);
else mount(hot?.data ?? {});

const styles = StyleSheet.create({
  stage: {
    width: '100%',
    height: 640,
    borderRadius: 36,
    overflow: 'hidden',
    backgroundColor: '#140a2e',
  },
  scrollContent: { minHeight: 1500 },
  topFade: { position: 'absolute', left: 0, right: 0, top: 0, height: 96 },
  titlePill: {
    position: 'absolute',
    top: 18,
    alignSelf: 'center',
    paddingHorizontal: 22,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  lensText: { color: '#fff', fontWeight: '700', fontSize: 15, opacity: 0.9 },
  actions: {
    position: 'absolute',
    right: 64,
    bottom: 104,
    flexDirection: 'row',
  },
  action: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { color: '#fff', fontSize: 22, fontWeight: '600' },
  tabBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 18,
    height: 68,
    borderRadius: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 10,
  },
  tab: { alignItems: 'center', gap: 5 },
  tabDot: {
    width: 22,
    height: 22,
    borderRadius: 7,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  tabDotActive: { backgroundColor: '#ffffff' },
  tabText: { color: '#fff', fontSize: 11, fontWeight: '600' },

  sunset: {
    height: 1500,
    // @ts-expect-error web-only gradient
    backgroundImage:
      'linear-gradient(180deg, #1b1147 0%, #6a2a8c 22%, #c2407a 42%, #ffb347 58%, #24103f 59%, #150a2c 100%)',
  },
  sun: {
    position: 'absolute',
    top: 150,
    right: 44,
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#ffe08a',
  },
  sunsetTitle: {
    position: 'absolute',
    top: 96,
    left: 22,
    color: '#fff',
    fontSize: 72,
    lineHeight: 70,
    fontWeight: '800',
    letterSpacing: -2,
  },
  stripe: {
    position: 'absolute',
    left: -40,
    right: -40,
    height: 22,
    transform: [{ rotate: '-14deg' }],
  },
  cards: {
    position: 'absolute',
    top: 640,
    left: 16,
    right: 16,
    gap: 14,
  },
  card: { borderRadius: 22, padding: 18, gap: 6 },
  cardTitle: { fontSize: 22, fontWeight: '800' },
  cardBody: { fontSize: 15, lineHeight: 21 },

  article: { backgroundColor: '#fbfaf7', padding: 22, paddingTop: 96, gap: 14 },
  articleTitle: { fontSize: 34, fontWeight: '800', color: '#16130f' },
  articleBody: { fontSize: 17, lineHeight: 26, color: '#2b2620' },

  gridScene: {
    height: 1500,
    backgroundColor: '#ffffff',
    // @ts-expect-error web-only gradient
    backgroundImage:
      'repeating-linear-gradient(90deg, #111 0 2px, transparent 2px 20px), repeating-linear-gradient(0deg, #111 0 2px, transparent 2px 20px), linear-gradient(135deg, #ff9a3d, #e0457b 50%, #3f2bb5)',
  },
  gridTitle: {
    position: 'absolute',
    top: 120,
    left: 20,
    fontSize: 44,
    fontWeight: '800',
    color: '#fff',
  },
});
