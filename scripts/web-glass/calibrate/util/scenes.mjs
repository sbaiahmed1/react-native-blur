// The scene format on the Node side: the constants and the checker come
// straight from the example app's scene-spec.ts, so the scripts and the app cannot
// disagree about it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(here, '..', '..', '..', '..');
export const LAB = path.resolve(here, '..', '..');

const specSource = fs.readFileSync(path.join(REPO, 'example', 'src', 'calibrate', 'scene-spec.ts'), 'utf8');
const spec = await import(
  `data:text/javascript;base64,${Buffer.from(transformSync(specSource, { loader: 'ts', format: 'esm' }).code).toString('base64')}`
);

export const {
  SCENE_WIDTH,
  SCENE_HEIGHT,
  FRAME_BAR,
  FRAME_GAP,
  FRAME_SIDE,
  FRAME_WIDTH,
  FRAME_HEIGHT,
  CODE_BITS,
  CODE_CELL_WIDTH,
  CODE_HEIGHT,
  CODE_INSET,
  BACKDROP_IDS,
  EDGES_BACKDROP,
  parseSceneSpec,
} = spec;

/** Captures are 3 px per pt: 1170x1800 px. */
export const SCALE = 3;

export const DEV_SCENES = path.join(REPO, 'example', 'src', 'calibrate', 'scenes.dev.json');
export const BACKDROP_DIR = path.join(REPO, 'example', 'assets', 'calibrate');

/** Reads a scene list (a JSON array, or one scene) and checks every scene. */
export function loadScenes(file = DEV_SCENES) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const scenes = (Array.isArray(json) ? json : [json]).map(parseSceneSpec);
  const seen = new Set();
  for (const scene of scenes) {
    if (seen.has(scene.id)) throw new Error(`${file}: two scenes are called ${scene.id}`);
    seen.add(scene.id);
  }
  return scenes;
}

/** Keeps the scenes `only` names: ids separated by commas, where `*` stands for any text. */
export function selectScenes(scenes, only) {
  if (!only) return scenes;
  const patterns = only.split(',').map((item) => {
    const source = item.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${source}$`);
  });
  const kept = scenes.filter((scene) => patterns.some((pattern) => pattern.test(scene.id)));
  if (kept.length === 0) throw new Error(`--only ${only} matches no scene`);
  return kept;
}

export const base64url = (text) => Buffer.from(text, 'utf8').toString('base64url');

/** The `?spec=` value of a scene. */
export const encodeSpec = (scene) => base64url(JSON.stringify(scene));

/**
 * The number the strip under a scene's frame must show: different for every
 * scene of a run and for the scene before it, so a capture is never mistaken
 * for the one that was on screen before.
 */
export function sceneCode(index, id) {
  let hash = 2166136261;
  for (const char of `${index}:${id}`) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  // Never 0, which is what a page without `code` draws.
  return ((hash >>> 0) % (2 ** CODE_BITS - 1)) + 1;
}

/** The PNG bytes of a scene's backdrop: the bundled file, or what its URL serves. */
export async function backdropBytes(scene) {
  if (typeof scene.backdrop === 'string') {
    return fs.readFileSync(path.join(BACKDROP_DIR, `${scene.backdrop}.png`));
  }
  const response = await fetch(scene.backdrop.uri);
  if (!response.ok) throw new Error(`${scene.backdrop.uri} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** Every rectangle a scene draws an effect in, in pt, with its corner radii [tl, tr, br, bl]. */
export function effectRects(scene) {
  const rects = [];
  const glass = (view) =>
    rects.push({
      kind: 'glass',
      x: view.x,
      y: view.y,
      width: view.width,
      height: view.height,
      radii: view.radii ?? Array(4).fill(view.radius ?? 0),
    });
  for (const view of scene.progressive ?? []) {
    rects.push({
      kind: 'progressive',
      x: view.x,
      y: view.y,
      width: view.width,
      height: view.height,
      radii: Array(4).fill(view.radius ?? 0),
    });
  }
  (scene.views ?? []).forEach(glass);
  for (const group of scene.groups ?? []) group.views.forEach(glass);
  return rects;
}

/** Reads `--name value` and `--flag` arguments. */
export function parseArgs(argv, flags = []) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    if (!item.startsWith('--')) throw new Error(`Unexpected argument ${item}`);
    const name = item.slice(2);
    if (flags.includes(name)) args[name] = true;
    else {
      if (i + 1 >= argv.length) throw new Error(`--${name} needs a value`);
      args[name] = argv[++i];
    }
  }
  return args;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
