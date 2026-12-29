// The mirror lab: the library's glass over scenes that stress the mirror route
// (a long list, content that changes, a canvas, form controls), driven by URL
// parameters so a script or a phone can set it up, with a readout of what the
// mirrors hold and how long frames take.
//
//   layout=stage|page|inline           glass over a scrolling box, fixed glass over a
//                                      scrolling page, or glass that scrolls with its content
//   scene=grid|text|colour|list|live   what is behind the glass
//   type=clear|regular                 glassType
//   draw=lens|before|none              the new glass, the 7.0.0 blur, or no glass
//   glasses=pill,lens,tab,actions,sheet  which pieces of glass to show
//   tint=#007AFF                       glassTintColor
//   h=560                              height of the stage in px
//   lx=0.5&ly=0.34                     where the loose lens sits
//   scroll=240                         where the scene starts
//   auto=600&secs=4                    scroll the scene at 600 px/s for 4 s and time the frames
//   zone=360&far=720&copies=3000&area=260000  the mirror's limits
//   fx=invert|nolens|lens|none         override the filter of every mirror: invert shows copies
//                                      that escape an SVG filter, nolens is the chain without the lens
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Animated,
  Easing,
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
  isLiquidGlassAvailable,
} from '@sbaiahmed1/react-native-blur';
import type { GlassType } from '@sbaiahmed1/react-native-blur';
// @ts-expect-error resolved by the lab's bundler
import {
  MIRROR_LIMITS,
  MIRROR_STATS,
  mirrorReports,
} from '@lib/glassMirror.web';
// @ts-expect-error resolved by the lab's bundler
import { glassRoute } from '@lib/glassSupport.web';

const params = new URLSearchParams(location.search);
const text = (name: string, fallback: string) => params.get(name) ?? fallback;
const number = (name: string, fallback: number) => {
  const value = Number(params.get(name));
  return params.has(name) && Number.isFinite(value) ? value : fallback;
};

for (const name of [
  'zone',
  'far',
  'copies',
  'area',
  'near',
  'step',
  'samples',
  'density',
  'lead',
  'shrinkGecko',
  'softening',
]) {
  if (params.has(name)) MIRROR_LIMITS[name] = number(name, MIRROR_LIMITS[name]);
}

const scene = text('scene', 'grid');
const glassType = text('type', 'clear') as GlassType;
const draw = text('draw', 'lens');
const tint = text('tint', 'clear');
const shown = new Set(text('glasses', 'pill,lens,tab,actions').split(','));
const stageHeight = number('h', 560);
const fx = params.get('fx');
const layout = text('layout', 'stage');

function Glass({
  style,
  children,
}: {
  style: object;
  children?: React.ReactNode;
}) {
  if (draw === 'none') return null;
  if (draw === 'before') {
    return (
      <BlurView blurType="regular" blurAmount={70} style={style}>
        {children}
      </BlurView>
    );
  }
  return (
    <LiquidGlassView
      glassType={glassType}
      glassTintColor={tint}
      style={style}
    >
      {children}
    </LiquidGlassView>
  );
}

const STRIPES = ['#19c2c9', '#ffffff', '#2a1670', '#ffc24a', '#e0457b'];

function ColourScene() {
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
    </View>
  );
}

const ARTICLE =
  'Glass on iOS 26 is a lens. Near its edge the surface curves, so what lies behind is bent toward the middle and appears squeezed and mirrored in a thin band. Red and blue bend by different amounts, which leaves a faint colour fringe. A bright line runs along the rim where the bevel catches the light. ';

function TextScene() {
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
    <View style={[styles.gridScene, { height: number('sh', 1500) }]}>
      <Text style={styles.gridTitle}>20 px grid</Text>
    </View>
  );
}

const HUES = ['#e0457b', '#19c2c9', '#ffc24a', '#3f2bb5', '#34c759', '#ff9500'];

function ListScene() {
  const rows = number('rows', 300);
  return (
    <View style={styles.list}>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.row}>
          <View
            style={[
              styles.avatar,
              { backgroundColor: HUES[index % HUES.length] },
            ]}
          >
            <Text style={styles.avatarText}>{index + 1}</Text>
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Row number {index + 1}</Text>
            <Text style={styles.rowBody}>
              Scrolls under the glass with everything in it.
            </Text>
          </View>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{(index * 7) % 100}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function Ticker() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setCount((value) => value + 1), 250);
    return () => clearInterval(timer);
  }, []);
  return <Text style={styles.ticker}>tick {count}</Text>;
}

function Slider() {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(x, {
          toValue: 160,
          duration: 1600,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
        Animated.timing(x, {
          toValue: 0,
          duration: 1600,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [x]);
  return (
    <Animated.View
      style={[styles.slider, { transform: [{ translateX: x }] }]}
    />
  );
}

function Rows() {
  const [first, setFirst] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setFirst((value) => value + 1), 900);
    return () => clearInterval(timer);
  }, []);
  return (
    <View style={styles.rows}>
      {Array.from({ length: 4 }, (_, index) => first + index).map((id) => (
        <View
          key={id}
          style={[styles.chip, { backgroundColor: HUES[id % HUES.length] }]}
        >
          <Text style={styles.chipText}>item {id}</Text>
        </View>
      ))}
    </View>
  );
}

function Painted() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return undefined;
    let frame = 0;
    const paint = (time: number) => {
      context.fillStyle = '#101828';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#ffc24a';
      const x = (Math.sin(time / 500) * 0.5 + 0.5) * (canvas.width - 40);
      context.fillRect(x, 10, 40, canvas.height - 20);
      frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <canvas
      ref={ref}
      width={320}
      height={60}
      style={{ width: 320, height: 60, borderRadius: 8 }}
    />
  );
}

function LiveScene() {
  return (
    <View style={styles.live}>
      <Text style={styles.liveTitle}>Things that change</Text>
      <Ticker />
      <Slider />
      <div
        className="lab-slide"
        style={{ width: 60, height: 24, background: '#19c2c9', borderRadius: 6 }}
      />
      <Rows />
      <Painted />
      <TextInput
        defaultValue="type here"
        style={styles.input}
        testID="lab-input"
        nativeID="lab-input"
      />
      <label style={{ color: '#fff' }}>
        <input type="checkbox" name="lab-check" defaultChecked /> a checkbox
      </label>
      <View style={{ height: 900 }} />
    </View>
  );
}

interface Stats {
  frames: number;
  mean: number;
  p95: number;
  max: number;
  slow: number;
}

function summarize(deltas: number[]): Stats {
  if (!deltas.length) return { frames: 0, mean: 0, p95: 0, max: 0, slow: 0 };
  const sorted = [...deltas].sort((a, b) => a - b);
  const sum = deltas.reduce((total, value) => total + value, 0);
  return {
    frames: deltas.length,
    mean: sum / deltas.length,
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    slow: deltas.filter((value) => value > 25).length,
  };
}

const format = (stats: Stats): string =>
  `${stats.frames} frames, mean ${stats.mean.toFixed(1)} ms, p95 ${stats.p95.toFixed(1)}, max ${stats.max.toFixed(1)}, over 25 ms: ${stats.slow}`;

interface LabApi {
  scroller: () => HTMLElement | null;
  auto: (speed: number, seconds: number) => Promise<Stats>;
  recent: () => Stats;
  reports: () => unknown[];
  result: Stats | null;
}

function Lab() {
  const scrollRef = useRef<ScrollView>(null);
  const stageRef = useRef<View>(null);
  const [lens, setLens] = useState({
    x: number('lx', 0.5),
    y: number('ly', 0.34),
  });
  const dragging = useRef(false);

  const scroller = (): HTMLElement | null =>
    layout === 'page'
      ? (document.scrollingElement as HTMLElement | null)
      : ((scrollRef.current as unknown as { getScrollableNode(): HTMLElement })
          ?.getScrollableNode?.() ?? null);

  const api = useMemo<LabApi>(() => {
    const recent: number[] = [];
    let last = 0;
    const record = (time: number) => {
      if (last) {
        recent.push(time - last);
        if (recent.length > 180) recent.shift();
      }
      last = time;
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
    const lab: LabApi = {
      scroller,
      recent: () => summarize(recent),
      reports: () => mirrorReports(),
      result: null,
      auto: (speed, seconds) =>
        new Promise((resolve) => {
          const node = scroller();
          if (!node) return resolve(summarize([]));
          const deltas: number[] = [];
          const limit = node.scrollHeight - node.clientHeight;
          let start = 0;
          let before = 0;
          let direction = 1;
          let position = node.scrollTop;
          const step = (time: number) => {
            if (!start) start = time;
            else {
              const delta = time - before;
              deltas.push(delta);
              position += (direction * speed * delta) / 1000;
              if (position >= limit || position <= 0) direction = -direction;
              position = Math.min(Math.max(position, 0), limit);
              node.scrollTop = position;
            }
            before = time;
            if (time - start < seconds * 1000) requestAnimationFrame(step);
            else {
              lab.result = summarize(deltas);
              resolve(lab.result);
            }
          };
          requestAnimationFrame(step);
        }),
    };
    (window as unknown as { __lab: LabApi }).__lab = lab;
    return lab;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const node = scroller();
    if (node && params.has('scroll')) node.scrollTop = number('scroll', 0);
    const hud = document.getElementById('hud');
    const paint = () => {
      const reports = mirrorReports() as Array<{
        state: string;
        layers: number;
        roots: number;
        budget: number;
      }>;
      const count = (state: string) =>
        reports.filter((report) => report.state === state).length;
      const copies = document.querySelectorAll('[data-rnblur-mirror] *').length;
      const lines = [
        `route ${glassRoute()} available ${isLiquidGlassAvailable()} dpr ${devicePixelRatio} ${draw}/${glassType}/${scene}`,
        `mirrors live ${count('live')} pending ${count('pending')} failed ${count('failed')} | copies ${copies} of ${document.querySelectorAll('*').length} nodes | roots ${reports.map((report) => report.roots).join(',')} layers ${reports.map((report) => report.layers).join(',')}`,
        `recent: ${format(api.recent())} | passes ${MIRROR_STATS.passes}, ${(MIRROR_STATS.ms / Math.max(MIRROR_STATS.passes, 1)).toFixed(2)} ms each`,
        api.result ? `auto: ${format(api.result)}` : '',
        (reports as Array<{ fault?: string | null }>)
          .map((report) => report.fault)
          .filter(Boolean)
          .join(' | '),
        (window as unknown as { __errors: string[] }).__errors.join(' | '),
      ];
      if (hud) hud.textContent = lines.filter(Boolean).join('\n');
      document.title = api.result ? `auto ${format(api.result)}` : 'mirror lab';
    };
    const timer = setInterval(paint, 400);
    let start: ReturnType<typeof setTimeout> | undefined;
    if (params.has('auto')) {
      start = setTimeout(
        () => api.auto(number('auto', 600), number('secs', 4)),
        number('wait', 1500)
      );
    }
    return () => {
      clearInterval(timer);
      clearTimeout(start);
    };
  }, [api]);

  // Overrides the filter of every mirror, to see the copy without the lens.
  useEffect(() => {
    if (!fx) return undefined;
    const timer = setInterval(() => {
      document
        .querySelectorAll<HTMLElement>('[data-rnblur-mirror]')
        .forEach((stage) => {
          const host = stage.parentElement;
          if (!host || host.closest('[data-rnblur-mirror]') !== null) return;
          const lens =
            (host.dataset.filter ??= getComputedStyle(host).filter).match(
              /url\([^)]*lens[^)]*\)/
            )?.[0] ?? 'none';
          if (fx === 'invert') {
            // An SVG filter, like the lens: a copy that Safari draws in a
            // layer of its own escapes it and keeps its colours.
            if (!document.getElementById('lab-invert')) {
              const svg = document.createElementNS(
                'http://www.w3.org/2000/svg',
                'svg'
              );
              svg.setAttribute('width', '0');
              svg.setAttribute('height', '0');
              svg.style.position = 'absolute';
              svg.innerHTML =
                '<filter id="lab-invert" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0"/></filter>';
              document.body.appendChild(svg);
            }
            host.style.filter = 'url(#lab-invert)';
          } else if (fx === 'nolens') {
            // The lens swapped for a filter that changes nothing. Dropping
            // it would start the chain with the blur, and Safari then draws
            // the rest of the chain a few pixels off.
            if (!document.getElementById('lab-same')) {
              const svg = document.createElementNS(
                'http://www.w3.org/2000/svg',
                'svg'
              );
              svg.setAttribute('width', '0');
              svg.setAttribute('height', '0');
              svg.style.position = 'absolute';
              svg.innerHTML =
                '<filter id="lab-same" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feOffset dx="0" dy="0"/></filter>';
              document.body.appendChild(svg);
            }
            host.style.filter = host.dataset.filter.replace(
              /url\([^)]*lens[^)]*\)/,
              'url(#lab-same)'
            );
          } else if (fx === 'none') host.style.filter = 'none';
          else if (fx === 'hue') host.style.filter = 'hue-rotate(120deg)';
          else if (fx === 'lens') host.style.filter = lens;
          else if (fx === 'lensblur') host.style.filter = `${lens} blur(2px)`;
          else if (fx === 'solid') {
            host.style.filter = 'blur(2px) url(#rnblur-mirror-solid)';
          } else if (fx === 'show') host.style.visibility = 'visible';
        });
    }, 300);
    return () => clearInterval(timer);
  }, []);

  // Runs a snippet from the URL over and over, to poke at the page of a
  // browser that has no console to hand, such as Safari on a simulator.
  useEffect(() => {
    const code = params.get('eval');
    if (!code) return undefined;
    // eslint-disable-next-line no-new-func
    const run = new Function(code);
    const timer = setInterval(() => {
      try {
        const out = run();
        if (out !== undefined) {
          (window as unknown as { __errors: string[] }).__errors = [String(out)];
        }
      } catch (error) {
        (window as unknown as { __errors: string[] }).__errors = [String(error)];
      }
    }, 400);
    return () => clearInterval(timer);
  }, []);

  const move = (event: { clientX: number; clientY: number }) => {
    const stage = stageRef.current as unknown as HTMLElement | null;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    setLens({
      x: Math.min(Math.max((event.clientX - rect.left) / rect.width, 0.1), 0.9),
      y: Math.min(Math.max((event.clientY - rect.top) / rect.height, 0.1), 0.9),
    });
  };
  const handlers = {
    onPointerDown: (event: any) => {
      dragging.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event: any) => {
      if (dragging.current) move(event.nativeEvent ?? event);
    },
    onPointerUp: () => {
      dragging.current = false;
    },
    onPointerCancel: () => {
      dragging.current = false;
    },
  };

  const content =
    scene === 'colour' ? (
      <ColourScene />
    ) : scene === 'text' ? (
      <TextScene />
    ) : scene === 'list' ? (
      <ListScene />
    ) : scene === 'live' ? (
      <LiveScene />
    ) : (
      <GridScene />
    );

  if (layout === 'page') {
    // The page itself scrolls under glass that stays in the window.
    const fixed = { position: 'fixed' } as object;
    return (
      <View>
        {content}
        <Glass style={[styles.pill, fixed, { top: 110 }]}>
          <Text style={styles.pillText}>Today</Text>
        </Glass>
        <View style={[styles.lens, fixed, { left: '50%', top: 300 }] as object}>
          <Glass style={styles.lensGlass}>
            <Text style={styles.lensText}>Fixed</Text>
          </Glass>
        </View>
        <Glass style={[styles.tabBar, fixed, { bottom: 120 }]}>
          <Text style={styles.lensText}>A bar fixed in the window</Text>
        </Glass>
      </View>
    );
  }

  if (layout === 'inline') {
    // Cards of glass scroll over a backdrop that stays.
    return (
      <View ref={stageRef} style={[styles.stage, { height: stageHeight }]}>
        <View style={StyleSheet.absoluteFill}>{content}</View>
        <ScrollView ref={scrollRef} style={StyleSheet.absoluteFill}>
          <View style={styles.cards}>
            {Array.from({ length: number('cards', 12) }, (_, index) => (
              <Glass key={index} style={styles.cardGlass}>
                <Text style={styles.lensText}>Card {index + 1}</Text>
              </Glass>
            ))}
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View ref={stageRef} style={[styles.stage, { height: stageHeight }]}>
      <ScrollView
        ref={scrollRef}
        style={StyleSheet.absoluteFill}
        showsVerticalScrollIndicator={false}
      >
        {content}
      </ScrollView>

      {shown.has('pill') ? (
        <Glass style={styles.pill}>
          <Text style={styles.pillText}>Today</Text>
        </Glass>
      ) : null}

      {shown.has('lens') ? (
        <View
          {...handlers}
          style={
            [
              styles.lens,
              { left: `${lens.x * 100}%`, top: `${lens.y * 100}%` },
            ] as object
          }
        >
          <Glass style={styles.lensGlass}>
            <Text style={styles.lensText}>Drag me</Text>
          </Glass>
        </View>
      ) : null}

      {shown.has('sheet') ? (
        <Glass style={styles.sheet}>
          <Text style={styles.lensText}>A large sheet of glass</Text>
        </Glass>
      ) : null}

      {shown.has('actions') ? (
        <LiquidGlassContainer spacing={12} style={styles.actions}>
          {['+', '♥', '↗'].map((glyph) => (
            <Glass key={glyph} style={styles.action}>
              <Text style={styles.actionText}>{glyph}</Text>
            </Glass>
          ))}
        </LiquidGlassContainer>
      ) : null}

      {shown.has('tab') ? (
        <Glass style={styles.tabBar}>
          {['Home', 'Search', 'Library', 'You'].map((tab) => (
            <View key={tab} style={styles.tab}>
              <View style={styles.tabDot} />
              <Text style={styles.tabText}>{tab}</Text>
            </View>
          ))}
        </Glass>
      ) : null}
    </View>
  );
}

const root = document.getElementById('app');
if (root) createRoot(root).render(<Lab />);

const styles = StyleSheet.create({
  stage: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#140a2e',
  },
  pill: {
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
  cards: { padding: 16, paddingTop: 70, gap: 16 },
  cardGlass: {
    height: 96,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lens: {
    position: 'absolute',
    width: 190,
    height: 120,
    marginLeft: -95,
    marginTop: -60,
    // @ts-expect-error web-only
    cursor: 'grab',
    touchAction: 'none',
    userSelect: 'none',
  },
  lensGlass: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lensText: { color: '#fff', fontWeight: '700', fontSize: 15, opacity: 0.9 },
  sheet: {
    position: 'absolute',
    left: 12,
    right: 12,
    top: 90,
    bottom: 100,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    position: 'absolute',
    right: 16,
    bottom: 104,
    flexDirection: 'row',
    gap: 10,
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

  list: { backgroundColor: '#fbfaf7' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e6e2da',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, fontWeight: '700', color: '#16130f' },
  rowBody: { fontSize: 13, color: '#5b5348' },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: '#16130f',
  },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },

  live: { backgroundColor: '#1d2a44', padding: 18, paddingTop: 80, gap: 14 },
  liveTitle: { fontSize: 28, fontWeight: '800', color: '#fff' },
  ticker: { fontSize: 40, fontWeight: '800', color: '#ffc24a' },
  slider: { width: 60, height: 24, borderRadius: 6, backgroundColor: '#e0457b' },
  rows: { gap: 6 },
  chip: { padding: 8, borderRadius: 8 },
  chipText: { color: '#fff', fontWeight: '700' },
  input: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 10,
    fontSize: 16,
    color: '#111',
  },
});
