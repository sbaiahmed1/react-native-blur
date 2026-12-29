// The scroll test: a phone-sized scene that scrolls under three glass views (a
// title pill, a card and a tab bar) and reports the time between frames.
// Query or hash parameters: draw=lens|before|none, glassType=clear|regular,
// scroll=js|smooth|hand, seconds, warmup, speed, rounds, copies, autostart=1,
// suite=1, bare=1.
import { Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  BlurView,
  LiquidGlassView,
  isLiquidGlassAvailable,
} from '@sbaiahmed1/react-native-blur';

type Draw = 'lens' | 'before' | 'none';
type GlassType = 'clear' | 'regular';
type Scroll = 'js' | 'smooth' | 'hand';

interface Config {
  /** lens: LiquidGlassView. before: what 7.0.0 drew. none: no glass. */
  draw: Draw;
  /** Only the lens reads it. */
  glassType: GlassType;
  /** Who moves the content: this page per frame, the browser, or a finger. */
  scroll: Scroll;
  /** Seconds of scrolling that are recorded. */
  seconds: number;
  /** Seconds of scrolling before the recording starts. */
  warmup: number;
  /** Scroll speed of `js`, in CSS px per second. */
  speed: number;
}

interface Stats {
  frames: number;
  mean: number;
  median: number;
  p95: number;
  p99: number;
  max: number;
  /** Share of frames slower than 60 fps, 0 to 1. See SLACK. */
  over16_7: number;
  /** Share of frames slower than 30 fps, 0 to 1. See SLACK. */
  over33_3: number;
  /** The same shares with no slack: at 60 Hz the first one is a coin flip. */
  strictOver16_7: number;
  strictOver33_3: number;
  /** The screen's frame interval as the deltas show it, in ms. */
  refreshMs: number;
  /** Share of frames longer than 1.5 screen intervals, 0 to 1. */
  missed: number;
}

interface Run extends Stats {
  config: Config;
  /** What the three views really drew: lens, blur or none. */
  drawn: string;
  /** The filters found on the glass layers. */
  filters: string[];
  /** CSS px the content moved while recording. */
  distance: number;
  /** The tab was hidden during the run, so the numbers are void. */
  interrupted: boolean;
  /** Every frame delta in ms, in order. */
  deltas: number[];
}

/**
 * A frame counts as over a budget when it is more than 10% over it. Browsers
 * round frame times (Safari and Firefox to 1 ms), so a steady 60 Hz stream
 * reads 16, 17, 17 and a literal "over 16.7" would call two thirds of perfect
 * frames slow. With the slack, "over 16.7 ms" means slower than 60 fps and
 * "over 33.3 ms" slower than 30 fps, at any refresh rate.
 */
const SLACK = 1.1;
const BUDGET_60 = 16.7;
const BUDGET_30 = 33.3;
const OVER_NOTE = `"Over 16.7 ms" counts the frames above ${(
  BUDGET_60 * SLACK
).toFixed(1)} ms and "over 33.3 ms" those above ${(BUDGET_30 * SLACK).toFixed(
  1
)} ms, because browsers round frame times.`;

const DEFAULTS: Config = {
  draw: 'lens',
  glassType: 'clear',
  scroll: 'js',
  seconds: 5,
  warmup: 0.5,
  speed: 1200,
};

// The modes a suite compares. glassType changes nothing but the lens.
const MODES: Array<[Draw, GlassType]> = [
  ['none', 'clear'],
  ['before', 'clear'],
  ['lens', 'clear'],
  ['lens', 'regular'],
];

const modeName = (config: Pick<Config, 'draw' | 'glassType'>): string =>
  config.draw === 'lens' ? `lens ${config.glassType}` : config.draw;

// ---------------------------------------------------------------------------
// Parameters

function readParams(): URLSearchParams {
  const params = new URLSearchParams(location.search);
  // The hash too, for hosts that do not keep a query string.
  for (const [key, value] of new URLSearchParams(location.hash.slice(1))) {
    params.set(key, value);
  }
  return params;
}

const params = readParams();

function oneOf<T extends string>(
  name: string,
  values: readonly T[],
  fallback: T
): T {
  const value = params.get(name) as T | null;
  return value !== null && values.includes(value) ? value : fallback;
}

function numberParam(name: string, fallback: number, min: number, max: number) {
  const value = Number(params.get(name));
  if (!params.has(name) || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

const urlConfig: Config = {
  draw: oneOf('draw', ['lens', 'before', 'none'] as const, DEFAULTS.draw),
  glassType: oneOf(
    'glassType',
    ['clear', 'regular'] as const,
    DEFAULTS.glassType
  ),
  scroll: oneOf('scroll', ['js', 'smooth', 'hand'] as const, DEFAULTS.scroll),
  seconds: numberParam('seconds', DEFAULTS.seconds, 0.5, 60),
  warmup: numberParam('warmup', DEFAULTS.warmup, 0, 10),
  speed: numberParam('speed', DEFAULTS.speed, 50, 20000),
};
const rounds = Math.round(numberParam('rounds', 3, 1, 20));
const autostart = params.get('autostart') === '1';
const suiteParam = params.get('suite') === '1';
// bare=1 shows the scene alone: no panels and no label, for a script that
// drives the page through window.__perfRun.
const bare = params.get('bare') === '1';
// copies=N draws the three glass views N times, one set over the other, to
// find how much glass a device takes before it misses frames.
const copies = Math.round(numberParam('copies', 1, 1, 64));

// ---------------------------------------------------------------------------
// Statistics

const round = (value: number, digits = 2): number =>
  Number(value.toFixed(digits));

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(index, 0)] as number;
}

function summarize(deltas: number[]): Stats {
  const sorted = [...deltas].sort((a, b) => a - b);
  const count = sorted.length;
  const share = (limit: number) =>
    count ? round(sorted.filter((d) => d > limit).length / count, 4) : 0;
  // The screen's interval: the usual length of the frames that were on time.
  const fast = quantile(sorted, 0.1);
  const onTime = sorted.filter((d) => d < fast * 1.3);
  const refreshMs = quantile(onTime, 0.5);
  return {
    frames: count,
    mean: count ? round(sorted.reduce((a, b) => a + b, 0) / count) : 0,
    median: round(quantile(sorted, 0.5)),
    p95: round(quantile(sorted, 0.95)),
    p99: round(quantile(sorted, 0.99)),
    max: round(sorted[count - 1] ?? 0),
    over16_7: share(BUDGET_60 * SLACK),
    over33_3: share(BUDGET_30 * SLACK),
    strictOver16_7: share(BUDGET_60),
    strictOver33_3: share(BUDGET_30),
    refreshMs: round(refreshMs),
    missed: share(refreshMs * 1.5),
  };
}

const medianOf = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  if (sorted.length === 0) return 0;
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
};

// ---------------------------------------------------------------------------
// The browser

function gpuName(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) return 'no WebGL';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(
      info
        ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER)
    );
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return 'unknown';
  }
}

const env = {
  // Which library sources the page was built from (see build.mjs).
  source: (window as unknown as { __perfSource?: unknown }).__perfSource ?? null,
  userAgent: navigator.userAgent,
  devicePixelRatio: window.devicePixelRatio,
  viewport: [window.innerWidth, window.innerHeight],
  screen: [window.screen.width, window.screen.height],
  gpu: gpuName(),
  cores: navigator.hardwareConcurrency ?? 0,
  copies,
  crossOriginIsolated: window.crossOriginIsolated === true,
  liquidGlassAvailable: isLiquidGlassAvailable(),
};

const nextFrame = (): Promise<number> =>
  new Promise((resolve) => requestAnimationFrame(resolve));
const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// The scene: long and varied, the same for every mode

function mulberry(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A made-up photo: a sky, hills and some round lights, as a JPEG data URL. */
function photo(seed: number): string {
  const random = mulberry(seed);
  const size = 360;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return '';
  const hue = Math.floor(random() * 360);
  const sky = context.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, `hsl(${hue}, 70%, 32%)`);
  sky.addColorStop(0.6, `hsl(${(hue + 40) % 360}, 80%, 62%)`);
  sky.addColorStop(1, `hsl(${(hue + 80) % 360}, 85%, 78%)`);
  context.fillStyle = sky;
  context.fillRect(0, 0, size, size);
  for (let hill = 0; hill < 4; hill++) {
    context.fillStyle = `hsl(${(hue + 180 + hill * 12) % 360}, 45%, ${
      34 - hill * 6
    }%)`;
    context.beginPath();
    context.moveTo(0, size);
    for (let x = 0; x <= size; x += 12) {
      const y =
        size * (0.5 + hill * 0.11) +
        Math.sin(x / (30 + hill * 9) + seed + hill) * (26 - hill * 4) +
        random() * 5;
      context.lineTo(x, y);
    }
    context.lineTo(size, size);
    context.fill();
  }
  for (let light = 0; light < 26; light++) {
    context.fillStyle = `hsla(${(hue + random() * 120) % 360}, 95%, 75%, ${
      0.25 + random() * 0.5
    })`;
    context.beginPath();
    context.arc(
      random() * size,
      random() * size,
      3 + random() * 16,
      0,
      Math.PI * 2
    );
    context.fill();
  }
  return canvas.toDataURL('image/jpeg', 0.82);
}

const PHOTOS = [11, 23, 37, 41, 59, 67].map(photo);

const STRIPES = ['#19c2c9', '#ffffff', '#2a1670', '#ffc24a', '#e0457b'];
const CARDS = [
  'Refraction',
  'Dispersion',
  'Rim light',
  'Merging',
  'Tint',
  'Press',
];
const ARTICLE =
  'Glass on iOS 26 is a lens. Near its edge the surface curves, so what lies behind is bent toward the middle and appears squeezed and mirrored in a thin band. Red and blue bend by different amounts, which leaves a faint colour fringe. A bright line runs along the rim where the bevel catches the light. ';
const PEOPLE = [
  'Amira',
  'Bastien',
  'Chidi',
  'Daniela',
  'Emre',
  'Freya',
  'Goran',
  'Hana',
  'Idris',
  'Jun',
  'Kalani',
  'Leila',
];
const AVATARS = ['#ff5e5b', '#00cecb', '#ffed66', '#7d5ba6', '#3ddc97', '#f18f01'];
const BANDS = [
  ['#0b132b', '#5bc0be'],
  ['#3a0ca3', '#f72585'],
  ['#ff9f1c', '#2ec4b6'],
  ['#d00000', '#ffba08'],
  ['#1b4332', '#95d5b2'],
  ['#22223b', '#f2e9e4'],
];

function Scene() {
  return (
    <View>
      <View style={styles.hero}>
        <View style={styles.sun} />
        <Text style={styles.heroTitle}>Liquid{'\n'}Glass</Text>
        {STRIPES.map((color, index) => (
          <View
            key={color}
            style={[
              styles.stripe,
              { backgroundColor: color, top: 420 + index * 46 },
            ]}
          />
        ))}
      </View>

      <View style={styles.cards}>
        {CARDS.map((label, index) => (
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

      <View style={styles.photos}>
        {Array.from({ length: 12 }, (_, index) => (
          <Image
            key={index}
            source={{ uri: PHOTOS[index % PHOTOS.length] }}
            style={styles.photo}
          />
        ))}
      </View>

      <View style={styles.article}>
        <Text style={styles.articleTitle}>Reading through glass</Text>
        {Array.from({ length: 7 }, (_, index) => (
          <Text key={index} style={styles.articleBody}>
            {ARTICLE}
          </Text>
        ))}
      </View>

      <View style={styles.list}>
        {Array.from({ length: 24 }, (_, index) => (
          <View key={index} style={styles.row}>
            <View
              style={[
                styles.avatar,
                { backgroundColor: AVATARS[index % AVATARS.length] },
              ]}
            >
              <Text style={styles.avatarText}>
                {(PEOPLE[index % PEOPLE.length] as string)[0]}
              </Text>
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>
                {PEOPLE[index % PEOPLE.length]}
              </Text>
              <Text style={styles.rowBody} numberOfLines={1}>
                Message {index + 1}: the tab bar floats over this row.
              </Text>
            </View>
            <Text style={styles.rowTime}>{(index * 7) % 24}:05</Text>
          </View>
        ))}
      </View>

      <View style={styles.grid}>
        <Text style={styles.gridTitle}>20 px grid</Text>
      </View>

      {BANDS.map(([from, to], index) => (
        <View
          key={from}
          style={[
            styles.band,
            // A web-only gradient: react-native-web passes it through.
            {
              backgroundImage: `linear-gradient(${
                100 + index * 35
              }deg, ${from}, ${to})`,
            } as object,
          ]}
        >
          <Text style={styles.bandNumber}>{index + 1}</Text>
          <Text style={styles.bandText}>Band {index + 1} of 6</Text>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// The three glass views

function Glass({
  config,
  name,
  frame,
  radius,
  inner,
  children,
}: {
  config: Config;
  name: string;
  frame: object;
  radius: number;
  inner?: object;
  children: React.ReactNode;
}) {
  const fill = [StyleSheet.absoluteFill, { borderRadius: radius }, inner];
  return (
    <View testID={`glass-${name}`} style={[frame, styles.untouched]}>
      {config.draw === 'lens' ? (
        // The library's own defaults, apart from the glass type.
        <LiquidGlassView glassType={config.glassType} style={fill}>
          {children}
        </LiquidGlassView>
      ) : config.draw === 'before' ? (
        // What 7.0.0 drew for LiquidGlassView on the web.
        <BlurView blurType="regular" blurAmount={70} style={fill}>
          {children}
        </BlurView>
      ) : (
        <View style={[fill, styles.noGlass]}>{children}</View>
      )}
    </View>
  );
}

const TABS = ['Home', 'Search', 'Library', 'You'];

function Stage({
  config,
  runKey,
  tag,
}: {
  config: Config;
  runKey: number;
  tag: string;
}) {
  return (
    <View key={runKey} style={styles.stage}>
      <ScrollView
        ref={(view: unknown) => {
          const scroll = view as { getScrollableNode?: () => unknown } | null;
          scroller = (scroll?.getScrollableNode?.() as HTMLElement) ?? null;
        }}
        style={StyleSheet.absoluteFill}
        showsVerticalScrollIndicator={false}
      >
        <Scene />
      </ScrollView>

      {Array.from({ length: copies }, (_, copy) => (
        <Fragment key={copy}>
          <Glass config={config} name="pill" frame={styles.pill} radius={22}>
            <Text style={styles.pillText}>Today</Text>
          </Glass>

          <Glass
            config={config}
            name="card"
            frame={styles.floatingCard}
            radius={28}
            inner={styles.floatingCardInner}
          >
            <Text style={styles.floatingTitle}>Now playing</Text>
            <Text style={styles.floatingBody}>
              Three glass views sit over the content: this card, the pill above and
              the tab bar below.
            </Text>
            <View style={styles.progress}>
              <View style={styles.progressDone} />
            </View>
          </Glass>

          <Glass
            config={config}
            name="tabs"
            frame={styles.tabBar}
            radius={33}
            inner={styles.tabBarInner}
          >
            {TABS.map((tab, index) => (
              <View key={tab} style={styles.tab}>
                <View style={[styles.tabDot, index === 0 && styles.tabDotActive]} />
                <Text style={styles.tabText}>{tab}</Text>
              </View>
            ))}
          </Glass>
        </Fragment>
      ))}

      {tag ? <div className="tag">{tag}</div> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Measuring

let scroller: HTMLElement | null = null;

/** What the glass layers really draw, read from the page. */
function drawnGlass(): { drawn: string; filters: string[] } {
  const filters = new Set<string>();
  for (const host of document.querySelectorAll('[data-testid^="glass-"]')) {
    for (const element of [host, ...host.querySelectorAll('*')]) {
      const style = getComputedStyle(element) as CSSStyleDeclaration & {
        webkitBackdropFilter?: string;
      };
      for (const [name, value] of [
        ['backdrop-filter', style.backdropFilter || style.webkitBackdropFilter],
        ['filter', style.filter],
      ]) {
        if (value && value !== 'none') filters.add(`${name}: ${value}`);
      }
    }
  }
  const all = [...filters];
  const drawn = all.some((filter) => filter.includes('url('))
    ? 'lens'
    : all.some((filter) => filter.includes('blur('))
      ? 'blur'
      : 'none';
  return { drawn, filters: all };
}

/** Resolves once the glass is in the page as it will be drawn. */
async function settle(config: Config): Promise<void> {
  await nextFrame();
  await nextFrame();
  if (config.draw === 'lens' && env.liquidGlassAvailable) {
    // The lens filter arrives a render after the views are measured.
    const deadline = performance.now() + 2000;
    while (drawnGlass().drawn !== 'lens' && performance.now() < deadline) {
      await nextFrame();
    }
  }
  await wait(350);
  await nextFrame();
}

function record(config: Config): Promise<Run> {
  return new Promise((resolve) => {
    const node = scroller as HTMLElement;
    const range = Math.max(node.scrollHeight - node.clientHeight, 1);
    const hop = Math.round(node.clientHeight * 0.9);
    const deltas: number[] = [];
    let distance = 0;
    // A page that is hidden gets no frames, so the run is void.
    let interrupted = document.hidden;
    let started = -1; // when the content first moved
    let recording = -1; // when the recording began
    let last = -1;
    let lastTop = 0;
    let direction = 1;
    // smooth: one browser-driven scroll at a time, a screen long.
    let resting = true; // the last one has ended
    let hopMoved = false; // it has begun to move
    let hopAge = 0; // ms since it was asked for
    let still = 0; // frames in place since it began to move
    const called = performance.now();

    const onHidden = () => {
      if (document.hidden) interrupted = true;
    };
    const onScrollEnd = () => {
      resting = true;
    };
    document.addEventListener('visibilitychange', onHidden);
    node.addEventListener('scrollend', onScrollEnd);
    node.scrollTop = 0;

    const finish = () => {
      document.removeEventListener('visibilitychange', onHidden);
      node.removeEventListener('scrollend', onScrollEnd);
      resolve({
        ...summarize(deltas),
        config,
        ...drawnGlass(),
        distance: Math.round(distance),
        interrupted,
        deltas: deltas.map((delta) => round(delta, 3)),
      });
    };

    const frame = (now: number) => {
      const delta = last < 0 ? 0 : now - last;
      last = now;
      let moved = true;

      if (config.scroll === 'js') {
        // The position comes from the clock, so a slow frame does not
        // shorten the distance.
        if (started < 0) started = now;
        const travelled = (config.speed * (now - started)) / 1000;
        const lap = travelled % (2 * range);
        const top = lap <= range ? lap : 2 * range - lap;
        node.scrollTop = top;
        if (recording >= 0) distance += Math.abs(top - lastTop);
        lastTop = top;
      } else {
        const top = node.scrollTop;
        moved = top !== lastTop;
        if (recording >= 0) distance += Math.abs(top - lastTop);
        lastTop = top;
        if (config.scroll === 'smooth') {
          if (started < 0) started = now;
          hopAge += delta;
          hopMoved = hopMoved || moved;
          still = moved || !hopMoved ? 0 : still + 1;
          // Where the browser has no scrollend event, three frames in place
          // end a hop, and so does a second in which nothing moved at all.
          if (resting || still >= 3 || (!hopMoved && hopAge > 1000)) {
            if (top + direction * hop > range) direction = -1;
            else if (top + direction * hop < 0) direction = 1;
            resting = false;
            hopMoved = false;
            hopAge = 0;
            still = 0;
            // The browser's own scrollTo: react-native-web replaces the one
            // on the node with React Native's.
            Element.prototype.scrollTo.call(node, {
              top: top + direction * hop,
              behavior: 'smooth',
            });
          }
          moved = true;
        } else if (started < 0 && moved) {
          started = now;
        }
      }

      if (started < 0) {
        // By hand: nothing has moved yet.
        if (performance.now() - called > 30000) return finish();
      } else if (recording < 0) {
        if (now - started >= config.warmup * 1000) recording = now;
      } else {
        // By hand, a frame with the finger at rest is not a scrolling frame.
        if (moved) deltas.push(delta);
        if (now - recording >= config.seconds * 1000) return finish();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

// ---------------------------------------------------------------------------
// The page

interface SuiteRow {
  name: string;
  runs: Run[];
}

interface Ui {
  view: 'start' | 'running' | 'result' | 'suite';
  config: Config;
  runKey: number;
  tag: string;
  result: Run | null;
  suite: SuiteRow[];
  note: string;
}

const ui: Ui = {
  view: bare ? 'running' : 'start',
  config: urlConfig,
  runKey: 0,
  tag: '',
  result: null,
  suite: [],
  note: '',
};

interface Perf {
  state: 'idle' | 'running' | 'done';
  env: typeof env;
  slack: number;
  config: Config;
  result: Run | null;
  suite: SuiteRow[] | null;
  summary: string;
}

const perf: Perf = {
  state: 'idle',
  env,
  slack: SLACK,
  config: urlConfig,
  result: null,
  suite: null,
  summary: '',
};

const hooks = window as unknown as {
  __perf: Perf;
  __perfReady: Promise<void>;
  __perfRun: (change?: Partial<Config>) => Promise<Run>;
  __perfSuite: (scroll?: Scroll) => Promise<SuiteRow[]>;
  __perfScrollTo: (top: number) => void;
  __perfGlass: () => Array<{ name: string; rect: number[] }>;
};
hooks.__perf = perf;
// For a script that takes pictures: place the content, and find the glass.
hooks.__perfScrollTo = (top) => {
  if (scroller) scroller.scrollTop = top;
};
hooks.__perfGlass = () =>
  [...document.querySelectorAll('[data-testid^="glass-"]')].map((element) => {
    const rect = element.getBoundingClientRect();
    return {
      name: (element.getAttribute('data-testid') ?? '').slice(6),
      rect: [rect.left, rect.top, rect.width, rect.height],
    };
  });

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

const line = (run: Stats): string =>
  `${run.frames} frames · mean ${run.mean} · median ${run.median} · p95 ${
    run.p95
  } · p99 ${run.p99} ms · >16.7ms ${percent(run.over16_7)} · >33.3ms ${percent(
    run.over33_3
  )}`;

const root = createRoot(document.getElementById('app') as HTMLElement);

function paint(): Promise<void> {
  root.render(<App />);
  return nextFrame().then(() => undefined);
}

/** Mounts a fresh scene for `config` and waits until its glass is drawn. */
async function mount(config: Config, tag: string): Promise<void> {
  ui.config = config;
  ui.runKey += 1;
  ui.tag = tag;
  ui.view = 'running';
  await paint();
  await settle(config);
}

// Only on https and localhost.
const canStayAwake = 'wakeLock' in navigator;
let wakeLock: { release(): Promise<void> } | null = null;
async function keepAwake(on: boolean): Promise<void> {
  try {
    if (on) {
      const lock = (
        navigator as unknown as {
          wakeLock?: { request(type: string): Promise<typeof wakeLock> };
        }
      ).wakeLock;
      wakeLock = (await lock?.request('screen')) ?? null;
    } else {
      await wakeLock?.release();
      wakeLock = null;
    }
  } catch {
    // The screen may dim. The run still counts unless the tab is hidden.
  }
}

/** Resolves when the page is on screen. */
const shown = (): Promise<void> =>
  new Promise((resolve) => {
    if (!document.hidden) return resolve();
    const check = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', check);
      resolve();
    };
    document.addEventListener('visibilitychange', check);
  });

let busy = false;
let fresh = true; // the scene is as it was mounted at load

async function runOne(change: Partial<Config> = {}): Promise<Run> {
  if (busy) throw new Error('a run is in progress');
  busy = true;
  const config = { ...ui.config, ...change };
  const sameGlass =
    config.draw === ui.config.draw && config.glassType === ui.config.glassType;
  perf.state = 'running';
  perf.config = config;
  document.title = `perf running · ${modeName(config)} ${config.scroll}`;
  if (bare && fresh && sameGlass) {
    // A script's first run uses the scene that is already drawn, so what it
    // measures around the run is scrolling and nothing else.
    ui.config = config;
    await hooks.__perfReady;
  } else {
    await mount(
      config,
      config.scroll === 'hand' && !bare ? 'Scroll up and down now' : ''
    );
  }
  fresh = false;
  const run = await record(config);
  perf.result = run;
  perf.state = 'done';
  perf.summary = `${modeName(config)} ${config.scroll} · ${line(run)}`;
  document.title = `perf done · ${perf.summary} · ${env.userAgent}`;
  ui.result = run;
  ui.view = bare ? 'running' : 'result';
  ui.note = run.interrupted
    ? 'The tab was hidden during the run. Run it again.'
    : '';
  await paint();
  busy = false;
  return run;
}

async function runSuite(scroll: Scroll = 'js'): Promise<SuiteRow[]> {
  if (busy) throw new Error('a run is in progress');
  busy = true;
  fresh = false;
  await keepAwake(true);
  perf.state = 'running';
  const rows: SuiteRow[] = MODES.map(([draw, glassType]) => ({
    name: modeName({ draw, glassType }),
    runs: [],
  }));
  const total = rounds * MODES.length;
  let interrupted = false;
  let retries = 0;
  for (let index = 0; index < total; index++) {
    // Each round starts one mode later, so no mode always runs on a cold or
    // a warm phone.
    const turn = Math.floor(index / MODES.length);
    const slot = (index + turn) % MODES.length;
    const [draw, glassType] = MODES[slot] as [Draw, GlassType];
    const config = { ...ui.config, draw, glassType, scroll };
    const label = `${index + 1}/${total} · ${modeName(config)}`;
    document.title = `perf running · ${label}`;
    await mount(
      config,
      scroll === 'hand' ? `Scroll up and down now · ${label}` : label
    );
    const run = await record(config);
    if (run.interrupted && retries < 5) {
      // The screen turned off or the tab was left. Wait for it to come back
      // and measure this mode again.
      retries += 1;
      document.title = 'perf paused · the page was hidden';
      await shown();
      await keepAwake(true);
      index -= 1;
      continue;
    }
    interrupted = interrupted || run.interrupted;
    (rows[slot] as SuiteRow).runs.push(run);
  }
  await keepAwake(false);
  perf.suite = rows;
  perf.state = 'done';
  perf.summary = rows
    .map((row) => `${row.name}: ${line(medianRun(row))}`)
    .join(' · ');
  document.title = `perf done · suite ${scroll} · ${perf.summary} · ${env.userAgent}`;
  ui.suite = rows;
  ui.view = 'suite';
  ui.note = interrupted
    ? 'The tab was hidden during a run. Run it again.'
    : '';
  await paint();
  busy = false;
  return rows;
}

hooks.__perfRun = runOne;
hooks.__perfSuite = runSuite;

/**
 * The screen's frame interval, from the runs of a suite that kept up. A run
 * that never keeps up cannot tell it, and would count no frame as missed.
 */
function screenInterval(rows: SuiteRow[]): number {
  const intervals = rows
    .flatMap((row) => row.runs.map((run) => run.refreshMs))
    .filter((interval) => interval > 0);
  if (intervals.length === 0) return 1000 / 60;
  const shortest = Math.min(...intervals);
  return medianOf(intervals.filter((interval) => interval <= shortest * 1.2));
}

/** The share of a run's frames longer than 1.5 intervals of the screen, 0 to 1. */
const missedShare = (run: Run, screenMs: number): number =>
  run.deltas.length
    ? run.deltas.filter((delta) => delta > 1.5 * screenMs).length /
      run.deltas.length
    : 0;

/** A mode's figures as the median over its runs. */
function medianRun(row: SuiteRow): Stats {
  const of = (key: keyof Stats) => medianOf(row.runs.map((run) => run[key]));
  return {
    frames: Math.round(of('frames')),
    mean: round(of('mean')),
    median: round(of('median')),
    p95: round(of('p95')),
    p99: round(of('p99')),
    max: round(of('max')),
    over16_7: of('over16_7'),
    over33_3: of('over33_3'),
    strictOver16_7: of('strictOver16_7'),
    strictOver33_3: of('strictOver33_3'),
    refreshMs: round(of('refreshMs')),
    missed: of('missed'),
  };
}

/** The median over a mode's runs, with the lowest and highest run. */
function suiteStat(
  row: SuiteRow,
  key: keyof Stats | ((run: Run) => number),
  scale = 1,
  digits = 1
): { value: number; text: string } {
  const values = row.runs.map(
    (run) => (typeof key === 'function' ? key(run) : run[key]) * scale
  );
  const value = medianOf(values);
  const low = Math.min(...values);
  const high = Math.max(...values);
  return {
    value,
    text: `${value.toFixed(digits)} (${low.toFixed(digits)} to ${high.toFixed(
      digits
    )})`,
  };
}

function suiteText(rows: SuiteRow[]): string {
  const first = rows[0]?.runs[0];
  const screenMs = screenInterval(rows);
  const missed = (run: Run) => missedShare(run, screenMs);
  const lines = [
    `Glass scroll frame time, ${first?.config.scroll ?? ''} scroll, ${
      first?.config.seconds ?? ''
    } s per run, ${rows[0]?.runs.length ?? 0} runs per mode`,
    'median over the runs (lowest to highest run), frame times in ms',
  ];
  for (const row of rows) {
    lines.push(
      `${row.name} [drew ${row.runs[0]?.drawn}]: frames ${
        suiteStat(row, 'frames', 1, 0).text
      } · mean ${suiteStat(row, 'mean').text} · median ${
        suiteStat(row, 'median').text
      } · p95 ${suiteStat(row, 'p95').text} · p99 ${
        suiteStat(row, 'p99').text
      } · over 16.7 ms ${suiteStat(row, 'over16_7', 100).text}% · over 33.3 ms ${
        suiteStat(row, 'over33_3', 100).text
      }% · missed a refresh ${suiteStat(row, missed, 100).text}%`
    );
  }
  lines.push(
    OVER_NOTE,
    `screen ${env.viewport.join('x')} at ${env.devicePixelRatio}x · ${(
      1000 / screenMs
    ).toFixed(0)} Hz · GPU ${env.gpu}`,
    env.userAgent
  );
  return lines.join('\n');
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    ui.note = 'Copied.';
  } catch {
    // No clipboard here: show the text so it can be selected.
    ui.note = text;
  }
  paint();
}

const suiteSeconds = (seconds: number): number =>
  Math.round(rounds * MODES.length * (seconds + urlConfig.warmup + 0.8));

function Start() {
  const config = ui.config;
  const select = <K extends 'draw' | 'glassType' | 'scroll'>(
    key: K,
    values: Array<Config[K]>
  ) => (
    <label>
      {key}
      <select
        value={config[key]}
        onChange={(event) => {
          ui.config = { ...ui.config, [key]: event.target.value };
          paint();
        }}
      >
        {values.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="panel">
      <h1>Glass scroll frame time</h1>
      <p>
        Scrolls a long page under three glass views and times every frame, with
        the new lens, with the 7.0.0 blur and with no glass.
      </p>
      <button className="primary" onClick={() => runSuite('js')}>
        Run all
        <small>about {suiteSeconds(config.seconds)} seconds, hands off</small>
      </button>
      <p className="hint">
        First: battery saver off, other tabs closed. Do not touch the screen
        while it runs.
      </p>
      {canStayAwake ? null : (
        <p className="note">
          This page cannot keep the screen on here (that needs https). Set the
          screen timeout to 2 minutes first. If the screen turns off, wake the
          phone and the run goes on.
        </p>
      )}
      <button onClick={() => runSuite('hand')}>
        Run all while I scroll by hand
        <small>keep flicking up and down until the results show</small>
      </button>
      <div className="one">
        {select('draw', ['lens', 'before', 'none'])}
        {select('glassType', ['clear', 'regular'])}
        {select('scroll', ['js', 'smooth', 'hand'])}
        <button onClick={() => runOne()}>Run this one</button>
      </div>
      <p className="hint">
        This browser {env.liquidGlassAvailable ? 'draws' : 'does not draw'} the
        lens{env.liquidGlassAvailable ? '.' : ', so "lens" is the blur fallback.'}
      </p>
      <p className="ua">{env.userAgent}</p>
    </div>
  );
}

function Result({ run }: { run: Run }) {
  const rows: Array<[string, string]> = [
    ['Frames', String(run.frames)],
    ['Mean', `${run.mean} ms`],
    ['Median', `${run.median} ms`],
    ['p95', `${run.p95} ms`],
    ['p99', `${run.p99} ms`],
    ['Over 16.7 ms', percent(run.over16_7)],
    ['Over 33.3 ms', percent(run.over33_3)],
  ];
  return (
    <div className="panel">
      <h1>
        {modeName(run.config)} · {run.config.scroll} scroll
      </h1>
      <dl className="big">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="hint">
        Drew: {run.drawn}. Longest frame {run.max} ms. Screen about{' '}
        {(1000 / Math.max(run.refreshMs, 1)).toFixed(0)} Hz, {percent(run.missed)}{' '}
        of frames missed a refresh. Moved {run.distance} px in{' '}
        {run.config.seconds} s.
      </p>
      <Foot text={`${perf.summary}\n${OVER_NOTE}\n${env.userAgent}`} />
      <p className="hint">{OVER_NOTE}</p>
    </div>
  );
}

function Suite({ rows }: { rows: SuiteRow[] }) {
  const first = rows[0]?.runs[0];
  const screenMs = screenInterval(rows);
  const missed = (run: Run) => missedShare(run, screenMs);
  return (
    <div className="panel">
      <h1>Frame time, {first?.config.scroll} scroll</h1>
      <p className="hint">
        In ms, the median of {rows[0]?.runs.length} runs of{' '}
        {first?.config.seconds} s.
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">mode</th>
            <th scope="col">median</th>
            <th scope="col">p95</th>
            <th scope="col">p99</th>
            <th scope="col">&gt;16.7</th>
            <th scope="col">&gt;33.3</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              <td>{suiteStat(row, 'median').value.toFixed(1)}</td>
              <td>{suiteStat(row, 'p95').value.toFixed(1)}</td>
              <td>{suiteStat(row, 'p99').value.toFixed(1)}</td>
              <td>{suiteStat(row, 'over16_7', 100).value.toFixed(1)}%</td>
              <td>{suiteStat(row, 'over33_3', 100).value.toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Missed a refresh of the {(1000 / screenMs).toFixed(0)} Hz screen:{' '}
        {rows
          .map(
            (row) =>
              `${row.name} ${suiteStat(row, missed, 100).value.toFixed(1)}%`
          )
          .join(', ')}
        .
      </p>
      <Foot text={suiteText(rows)} json />
      <p className="hint">{OVER_NOTE}</p>
      {rows.map((row) => (
        <section key={row.name} className="mode">
          <h2>
            {row.name}
            <small> drew {row.runs[0]?.drawn}</small>
          </h2>
          <p className="hint">Median run (lowest to highest run)</p>
          <dl className="big">
            <div>
              <dt>Frames</dt>
              <dd>{suiteStat(row, 'frames', 1, 0).text}</dd>
            </div>
            <div>
              <dt>Mean</dt>
              <dd>{suiteStat(row, 'mean').text} ms</dd>
            </div>
            <div>
              <dt>Median</dt>
              <dd>{suiteStat(row, 'median').text} ms</dd>
            </div>
            <div>
              <dt>p95</dt>
              <dd>{suiteStat(row, 'p95').text} ms</dd>
            </div>
            <div>
              <dt>p99</dt>
              <dd>{suiteStat(row, 'p99').text} ms</dd>
            </div>
            <div>
              <dt>Over 16.7 ms</dt>
              <dd>{suiteStat(row, 'over16_7', 100).text} %</dd>
            </div>
            <div>
              <dt>Over 33.3 ms</dt>
              <dd>{suiteStat(row, 'over33_3', 100).text} %</dd>
            </div>
            <div>
              <dt>Missed a refresh</dt>
              <dd>{suiteStat(row, missed, 100).text} %</dd>
            </div>
          </dl>
        </section>
      ))}
    </div>
  );
}

function Foot({ text, json }: { text: string; json?: boolean }) {
  return (
    <>
      {ui.note ? <p className="note">{ui.note}</p> : null}
      <div className="one">
        <button onClick={() => copy(text)}>Copy results</button>
        {json ? (
          <button onClick={() => copy(JSON.stringify(perf))}>
            Copy every frame (JSON)
          </button>
        ) : null}
        <button
          onClick={() => {
            ui.view = 'start';
            ui.note = '';
            paint();
          }}
        >
          Back
        </button>
      </div>
      <p className="ua">
        {env.viewport.join('x')} at {env.devicePixelRatio}x · {env.gpu}
        <br />
        {env.userAgent}
      </p>
    </>
  );
}

function App() {
  return (
    <>
      <Stage config={ui.config} runKey={ui.runKey} tag={ui.tag} />
      {ui.view === 'start' ? <Start /> : null}
      {ui.view === 'result' && ui.result ? <Result run={ui.result} /> : null}
      {ui.view === 'suite' ? <Suite rows={ui.suite} /> : null}
    </>
  );
}

document.title = `perf idle · ${modeName(urlConfig)} ${urlConfig.scroll}`;
hooks.__perfReady = paint().then(() => settle(urlConfig));
if (autostart) {
  hooks.__perfReady.then(() => (suiteParam ? runSuite(urlConfig.scroll) : runOne()));
}

const styles = StyleSheet.create({
  stage: { flex: 1, overflow: 'hidden', backgroundColor: '#140a2e' },
  noGlass: { overflow: 'hidden' },
  // A finger that lands on the glass scrolls the content under it, so the
  // whole screen scrolls by hand.
  untouched: { pointerEvents: 'none' },

  // The three glass views, sized as on a phone.
  pill: {
    position: 'absolute',
    top: 54,
    alignSelf: 'center',
    width: 168,
    height: 44,
  },
  pillText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
    lineHeight: 44,
    textAlign: 'center',
  },
  floatingCard: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: 300,
    height: 168,
  },
  floatingCardInner: { padding: 20, gap: 8 },
  floatingTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  floatingBody: { color: '#fff', fontSize: 15, lineHeight: 21 },
  progress: {
    marginTop: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.3)',
  },
  progressDone: {
    width: '40%',
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fff',
  },
  tabBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 22,
    height: 66,
  },
  tabBarInner: {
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

  hero: {
    height: 900,
    overflow: 'hidden',
    // @ts-expect-error web-only gradient
    backgroundImage:
      'linear-gradient(180deg, #1b1147 0%, #6a2a8c 26%, #c2407a 48%, #ffb347 66%, #24103f 67%, #150a2c 100%)',
  },
  sun: {
    position: 'absolute',
    top: 210,
    right: 44,
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#ffe08a',
  },
  heroTitle: {
    position: 'absolute',
    top: 130,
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
  cards: { padding: 16, gap: 14, backgroundColor: '#150a2c' },
  card: { borderRadius: 22, padding: 18, gap: 6 },
  cardTitle: { fontSize: 22, fontWeight: '800' },
  cardBody: { fontSize: 15, lineHeight: 21 },
  photos: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    padding: 6,
    backgroundColor: '#0c0c10',
  },
  photo: { width: '48.4%', aspectRatio: 1, borderRadius: 10 },
  article: { backgroundColor: '#fbfaf7', padding: 22, gap: 14 },
  articleTitle: { fontSize: 34, fontWeight: '800', color: '#16130f' },
  articleBody: { fontSize: 17, lineHeight: 26, color: '#2b2620' },
  list: { backgroundColor: '#ffffff' },
  row: {
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e6e6ea',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#16130f', fontSize: 18, fontWeight: '800' },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, fontWeight: '700', color: '#16130f' },
  rowBody: { fontSize: 14, color: '#6b6b76' },
  rowTime: { fontSize: 13, color: '#8a8a96' },
  grid: {
    height: 900,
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
  band: { height: 300, padding: 22, justifyContent: 'flex-end' },
  bandNumber: {
    position: 'absolute',
    top: 4,
    right: 22,
    fontSize: 160,
    fontWeight: '800',
    color: 'rgba(255,255,255,0.35)',
  },
  bandText: { fontSize: 22, fontWeight: '700', color: '#fff' },
});
