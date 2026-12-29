// The calibration page: one scene of example/src/calibrate drawn through
// react-native-web from the library's web sources, inside the same magenta
// frame the iOS app draws.
//
//   ?scene=<id>               a scene of scenes.dev.json
//   ?spec=<base64url JSON>    any scene
//   &code=<0..65535>          the bits of the strip under the frame
//   &look=<base64url JSON>    values laid over GLASS_LOOKS before the first render
//   &draw=before              glass as 7.0.0 drew it: a blur under a tint
//   &remote=<session>         take scenes from the server that serves the page
//
// `window.__calibrate` tells a capture script what is on the page and lets it
// show another scene without a reload.
import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { View } from 'react-native';
import { BlurView } from '@sbaiahmed1/react-native-blur';
// Namespace imports, so a source tree without these modules or exports still
// builds: the page then reports that it has no looks or no route.
import * as lookModule from 'rnblur-src/glassLook';
import * as supportModule from 'rnblur-src/glassSupport.web';

import { CalibrateFrame } from '../../../../example/src/calibrate/CalibrateScene';
import type { RenderGlass } from '../../../../example/src/calibrate/CalibrateScene';
import devScenes from '../../../../example/src/calibrate/scenes.dev.json';
import {
  BACKDROP_IDS,
  FRAME_HEIGHT,
  FRAME_SIDE,
  SURROUND_COLORS,
  decodeBase64Url,
  decodeSceneSpec,
  parseCode,
  parseSceneSpec,
} from '../../../../example/src/calibrate/scene-spec';
import type { SceneSpec } from '../../../../example/src/calibrate/scene-spec';

type Draw = 'lens' | 'before';
type Plain = Record<string, unknown>;

const params = new URLSearchParams(location.search);

const isPlain = (value: unknown): value is Plain => typeof value === 'object' && value !== null && !Array.isArray(value);

/** `patch` laid over `target`. Every object on the way is a new one, so nothing that holds the old one sees it change. */
function merged(target: unknown, patch: unknown): unknown {
  if (!isPlain(patch) || !isPlain(target)) return patch;
  const out: Plain = { ...target };
  for (const [key, value] of Object.entries(patch)) out[key] = merged(target[key], value);
  return out;
}

const looks = (lookModule as { GLASS_LOOKS?: Plain }).GLASS_LOOKS ?? null;
let appliedLook: Plain | null = null;
let problem: string | null = null;
const lookParam = params.get('look');
if (lookParam) {
  try {
    const patch = JSON.parse(decodeBase64Url(lookParam)) as unknown;
    if (!isPlain(patch)) throw new Error('?look= is not an object');
    if (!looks) throw new Error('this source tree exports no GLASS_LOOKS from src/glassLook.ts');
    for (const [type, value] of Object.entries(patch)) {
      // A patch must have the shape of the looks it is laid over: one that
      // names a value at the wrong depth would be taken and change nothing.
      const known = looks[type];
      if (!isPlain(known)) throw new Error(`GLASS_LOOKS has no glass type ${type}`);
      if (!isPlain(value)) throw new Error(`?look=: ${type} is not an object`);
      for (const key of Object.keys(value)) {
        if (!(key in known)) throw new Error(`?look=: GLASS_LOOKS.${type} has no ${key} (it has ${Object.keys(known).join(', ')})`);
      }
      looks[type] = merged(known, value);
    }
    appliedLook = patch;
  } catch (error) {
    problem = `look: ${error instanceof Error ? error.message : String(error)}`;
  }
}

const backdrops = Object.fromEntries(BACKDROP_IDS.map((id) => [id, { uri: `backdrops/${id}.png` }])) as Record<
  (typeof BACKDROP_IDS)[number],
  { uri: string }
>;

/** What 7.0.0 drew for LiquidGlassView on the web: a strong blur under a light tint. */
const renderBefore: RenderGlass = (glass, style, key) => {
  const tint = glass.tint?.trim().toLowerCase();
  const clear = !tint || tint === 'clear' || tint === 'transparent';
  const alpha = Math.round(Math.min(Math.max(glass.opacity ?? 1, 0), 1) * 0.35 * 255)
    .toString(16)
    .padStart(2, '0');
  const overlay = clear ? undefined : /^#[0-9a-f]{6}$/.test(tint) ? `${tint}${alpha}` : glass.tint;
  return <BlurView key={key} blurType="regular" blurAmount={70} overlayColor={overlay} style={style} />;
};

interface Shown {
  spec: SceneSpec | null;
  code: number;
  draw: Draw;
  /** Counts the scenes shown, so the same scene shown twice still mounts anew. */
  turn: number;
  /** False once a capture script has read the bars, the strip and the probe and wants them gone. */
  markers: boolean;
}

let shown: Shown = { spec: null, code: 0, draw: params.get('draw') === 'before' ? 'before' : 'lens', turn: 0, markers: true };
const listeners = new Set<() => void>();

const state = {
  /** True once the backdrop of the scene on the page has loaded. */
  ready: false,
  /** True when the backdrop of the scene on the page did not load. */
  failed: false,
  /** What is wrong with the page's parameters, or null. */
  problem,
  /** The id of the scene on the page, or null. */
  scene: null as string | null,
  code: 0,
  draw: shown.draw,
  /** How this browser draws glass, as the library's glassRoute() says, or null when the source has none. */
  route: null as string | null,
  /** The `?look=` values that were laid over GLASS_LOOKS, or null. */
  look: appliedLook,
  /** GLASS_LOOKS as the library reads it now, or null when the source has none. */
  looks,
  userAgent: navigator.userAgent,
  devicePixelRatio: window.devicePixelRatio,
  /** The colour scheme the page sees, which the scene's must match. */
  scheme: () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  /** Shows another scene without a reload. */
  show(spec: unknown, code = 0, draw: Draw = shown.draw) {
    state.ready = false;
    state.failed = false;
    try {
      const parsed = parseSceneSpec(spec);
      // The page around the scene is the surround, as the app's screen is.
      document.body.style.background = SURROUND_COLORS[parsed.scheme];
      shown = { spec: parsed, code, draw, turn: shown.turn + 1, markers: true };
      state.problem = problem;
      state.scene = parsed.id;
    } catch (error) {
      shown = { spec: null, code, draw, turn: shown.turn + 1, markers: true };
      state.problem = error instanceof Error ? error.message : String(error);
      state.scene = null;
    }
    state.code = code;
    state.draw = draw;
    listeners.forEach((listener) => listener());
  },
  /** Hides or shows the bars, the strip and the probe. The scene on the page stays mounted. */
  setMarkers(markers: boolean) {
    shown = { ...shown, markers };
    listeners.forEach((listener) => listener());
  },
};
try {
  const glassRoute = (supportModule as { glassRoute?: () => string }).glassRoute;
  state.route = glassRoute ? glassRoute() : null;
} catch (error) {
  state.route = `error: ${error instanceof Error ? error.message : String(error)}`;
}
(window as unknown as { __calibrate: typeof state }).__calibrate = state;

function Page() {
  const now = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shown
  );
  return (
    <View>
      {now.spec ? (
        <CalibrateFrame
          key={now.turn}
          spec={now.spec}
          code={now.code}
          backdrops={backdrops}
          markers={now.markers}
          renderGlass={now.draw === 'before' ? renderBefore : undefined}
          onReady={() => {
            state.ready = true;
          }}
          onFailed={() => {
            state.failed = true;
          }}
        />
      ) : null}
      {/* Tells a capture whether this browser draws backdrop-filter at all:
          stripes one px wide, the right half of them under a blur. */}
      <div
        style={{
          display: now.markers ? 'block' : 'none',
          position: 'absolute',
          left: FRAME_SIDE + 4,
          top: FRAME_HEIGHT + 8,
          width: 96,
          height: 12,
          backgroundImage: 'repeating-linear-gradient(90deg, #000 0 1px, #fff 1px 2px)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 48,
            top: 0,
            width: 48,
            height: 12,
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)',
          }}
        />
      </div>
    </View>
  );
}

const first = params.get('spec');
const named = params.get('scene');
try {
  if (first) state.show(decodeSceneSpec(first), parseCode(params.get('code')));
  else if (named) {
    const found = (devScenes as Array<{ id: string }>).find((item) => item.id === named);
    if (!found) throw new Error(`No scene called ${named}.`);
    state.show(found, parseCode(params.get('code')));
  }
} catch (error) {
  state.problem = error instanceof Error ? error.message : String(error);
}

createRoot(document.getElementById('root') as HTMLElement).render(<Page />);

// Remote control, for a browser nothing can script (Safari on a simulator):
// the page asks the server for the next scene and tells it what it shows.
const session = params.get('remote');
if (session) {
  const report = () => ({
    ready: state.ready,
    failed: state.failed,
    problem: state.problem,
    scene: state.scene,
    code: state.code,
    draw: state.draw,
    route: state.route,
    look: state.look,
    userAgent: state.userAgent,
    devicePixelRatio: state.devicePixelRatio,
    scheme: state.scheme(),
    markers: shown.markers,
  });
  let turn = 0;
  const poll = async () => {
    try {
      const response = await fetch(`remote/next?after=${turn}&session=${encodeURIComponent(session)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(report()),
      });
      const next = (await response.json()) as { turn: number; spec?: unknown; code?: number; draw?: Draw; markers?: boolean };
      if (next.turn > turn && next.spec) {
        turn = next.turn;
        state.show(next.spec, next.code, next.draw);
      }
      if (next.turn === turn && next.markers === false && shown.markers) state.setMarkers(false);
      setTimeout(poll, 150);
    } catch {
      setTimeout(poll, 500);
    }
  };
  poll();
}
